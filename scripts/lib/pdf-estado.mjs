// pdf-estado — extractor puro de estados de cuenta PDF (SPEC-finanzas§ingesta, extensión PDF).
//
// ENTRADA: la salida XHTML de `pdftotext -bbox-layout` (poppler, binario de sistema).
// Este módulo NUNCA abre un PDF: es una función pura sobre TEXTO. Por eso los fixtures
// de test son XHTML sintético y NO hay un solo PDF en el árbol trackeado.
//
// POR QUÉ bbox y no `-layout`: medido sobre un estado real, `pdftotext -layout` linealiza
// el documento y deja fecha e importe en LÍNEAS DISTINTAS (0 filas recuperadas de ~34).
// Con coordenadas por palabra y agrupamiento por banda horizontal, se recuperan todas.
//
// LEAK RULE (regla de hierro, heredada del gate): errores, omitidas y diagnósticos cargan
// FILA + CATEGORÍA + FORMA, jamás el valor. Las descripciones y montos viajan dentro de la
// estructura de retorno hacia el ledger (gitignored), nunca hacia stdout.
//
// FAIL-CLOSED (FC decisión 6): mes ambiguo, orden no monótono, día inválido para el mes,
// o importe no parseable ⇒ se RECHAZA el estado entero. El costo de un falso rechazo es
// fricción; el de un ledger con basura, corrupción silenciosa.

import { componer } from "./movimientos-composicion.mjs";
// SPEC-F2§H1 — la banda de unas filas, con su margen. Vive en `ocr-regiones` (PURO, sin
// dependencias) porque es la unidad que consume `combinarPorRegion`; acá se usa para que las
// bandas que declaran los perfiles se midan con la MISMA regla que después las combina.
import { bandaDeFilas } from "./ocr-regiones.mjs";
// SPEC-F2§D1 — el cajón aparte: la fila que el pie NO totaliza, conservada SIN clasificar. El
// juicio vive allá (PURO); acá sólo se le pasan los hechos de la fila con el vocabulario de
// tokens de este archivo, que es el único que define qué es un IMPORTE.
import {
  capturaFueraDelDetalle,
  NOMBRE_COLUMNA_MONTO,
  SECCIONES_CLASIFICABLES,
} from "./fuera-del-detalle.mjs";
// SPEC-F2§B11-GEO — la tabla que el documento DIBUJA. La dependencia va en UN solo sentido: el
// lector conoce la geometría, la geometría no conoce el lector (no sabe qué es una fecha ni un
// importe, y por eso no puede filtrarse contenido por ahí).
import {
  mismaFirmaDeColumnas, rejillasDePagina, MIN_RENGLONES_DE_REJILLA,
  fusionarColineales, dentroDeLaRejilla, FRACCION_DE_SOLAPE,
} from "./rejilla.mjs";
import { TOL_ALINEACION, horizontales } from "./pdf-rayas.mjs";
// SPEC-F2§B11-SIGNO — el signo que el banco imprime en la celda de cada renglón. La celda la dibuja
// la tabla y el glifo lo lee la capa estructural: el lector sólo pregunta qué hay ahí.
import { signoDeFila } from "./celda-de-signo.mjs";
// SPEC-F1§A2 — la ECUACIÓN de cada convención de saldo vive UNA vez, en `veredicto-explicable`
// (PURO, sin imports: no hay ciclo). Acá la consume el bloque de `santander-débito` para
// corroborar una lectura recompuesta. Escribirla de nuevo sería la segunda definición del mismo
// hecho, y la que se queda atrás es la que un día acepta un bloque que no cierra.
import { ECUACIONES } from "./veredicto-explicable.mjs";

const RE_WORD =
  /<word\s+xMin="([\d.eE+-]+)"\s+yMin="([\d.eE+-]+)"\s+xMax="([\d.eE+-]+)"\s+yMax="([\d.eE+-]+)"\s*>([\s\S]*?)<\/word>/gi;

const ENTIDADES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&#39;": "'" };

/** Desescapa las entidades XML que emite pdftotext. */
export function desescapar(s) {
  return String(s).replace(/&(amp|lt|gt|quot|apos|#39);/g, (m) => ENTIDADES[m] ?? m);
}

/**
 * XHTML de `pdftotext -bbox-layout` → páginas con palabras posicionadas.
 * `yMin` se REINICIA en cada página: agrupar globalmente mezcla filas de páginas
 * distintas (error medido: 39 filas → 0). Por eso el corte por página es estructural.
 * @returns {Array<{numero:number, palabras:Array<{x:number,y:number,x2:number,texto:string}>}>}
 */
export function parsePaginas(xhtml) {
  const partes = String(xhtml).split(/<page\b/i).slice(1);
  return partes.map((p, i) => {
    const palabras = [];
    RE_WORD.lastIndex = 0;
    let m;
    while ((m = RE_WORD.exec(p)) !== null) {
      const texto = desescapar(m[5]).trim();
      if (texto === "") continue;
      palabras.push({ x: parseFloat(m[1]), y: parseFloat(m[2]), x2: parseFloat(m[3]), texto });
    }
    return { numero: i + 1, palabras };
  });
}

/** La tolerancia vertical con que `agruparFilas` decide que dos topes están «a la misma altura».
 *  Exportada para que quien necesite esa misma pregunta (la franja de §B11-FRANJA, que asigna topes
 *  a renglones dibujados) no escriba un segundo 3. */
export const TOL_BANDA = 3.0;

/**
 * Agrupa palabras en filas visuales por cercanía vertical, con TOLERANCIA REAL.
 * NO usar bucketing por módulo (`round(y/2)`): parte en dos buckets una fecha en y=100.4
 * y un importe en y=101.6 de la MISMA fila (error medido: 39 filas → 0).
 * @returns {Array<Array<{x,y,x2,texto}>>} filas ordenadas por y, palabras ordenadas por x.
 */
export function agruparFilas(palabras, tol = TOL_BANDA) {
  const orden = [...palabras].sort((a, b) => a.y - b.y || a.x - b.x);
  const filas = [];
  let actual = [];
  let ref = null;
  for (const w of orden) {
    if (ref === null || Math.abs(w.y - ref) <= tol) {
      if (ref === null) ref = w.y;
      actual.push(w);
    } else {
      filas.push(actual);
      actual = [w];
      ref = w.y;
    }
  }
  if (actual.length) filas.push(actual);
  return filas.map((f) => f.sort((a, b) => a.x - b.x));
}

// ── LAS FILAS NO SON DE ALTO UNIFORME, Y LA BANDA NO ES EL RENGLÓN (recibo 0214) ─────────────
//
// `agruparFilas` contesta "¿qué palabras están a la misma ALTURA?", que es una pregunta sobre
// la TINTA. El renglón IMPRESO es otra cosa: una descripción larga estira su celda, y entonces
// el banco imprime los importes centrados contra una celda de DOS renglones — o la descripción
// envuelta debajo de una fecha que se quedó arriba. Las piezas de UN renglón impreso caen en
// BANDAS DISTINTAS, el segmentador de líneas (tesseract por el carril OCR, poppler por el de
// capa de texto) ya no las reúne, y ninguna mitad sobrevive sola al predicado de fila.
//
// POR QUÉ ESTO SE PERDÍA EN SILENCIO, que es lo que lo volvió caro: `meta.candidatas` sólo
// cuenta lo que `esMovimiento` acepta, así que una fila partida no es candidata — no cae en
// `omitidas` ni en `perdidas`, y el lector reporta CERO de las dos. MEDIDO en
// `estado-santander-debito-alto-variable.xhtml`: 6 renglones impresos, 4 capturados,
// `omitidas: 0`, `perdidas: 0`. La única señal era el descuadre, y la cadena de saldo —que
// pierde su paso donde falta una fila— acusa al VECINO, o sea manda a curar el testigo.
//
// LAS MITADES FALLAN CONDICIONES DISTINTAS, y por eso no hay un síntoma único que grepear: la
// mitad con la fecha puede quedarse sin IMPORTE (importes en su propia banda), sin TXT
// (descripción en su propia banda), o ser sólo `fecha + folio` (la forma que el capitán midió
// sobre el documento real: la descripción se queda CON los importes y lo que se va a otra banda
// es el par fecha+folio). Las tres salen del MISMO defecto.
//
// ⚠ Y LA FIRMA NO LAS DISTINGUE: `firmaFila` COLAPSA los TXT consecutivos, así que
// `TXT|IMPORTE|IMPORTE` es TRES renglones distintos — `[fecha, desc, imp, imp]` (COMPLETO, se
// captura), `[desc, imp, imp]` (le falta fecha+folio) y `[fecha, imp, imp]` (le falta la
// descripción). MEDIDO. Por eso el histograma de `--inspeccionar` no puede decir cuál de las dos
// roturas tiene un documento, y por eso este módulo cubre las dos sin elegir entre ellas.
//
// LO QUE ESTA REPARACIÓN NO PUEDE HACER, y es su garantía entera: **sólo se la consulta cuando
// `esMovimiento` ya dijo NO**. Una fila que hoy se captura no entra acá, así que ninguna lectura
// que hoy funciona puede cambiar — la reparación sólo convierte un no-candidato en candidato.
// No afloja ningún juez: ni el CUADRE, ni el árbitro, ni una tolerancia. Al revés: una reunión
// equivocada mete una fila de más en la Σ y el cuadre —exacto para este perfil— la RECHAZA.
//
// EL LÍMITE LO PONE EL DOCUMENTO, NO UNA CONSTANTE: se absorben las bandas vecinas mientras NO
// abran otro movimiento (en este perfil, mientras no empiecen con su fecha explícita), y se para
// en la primera que completa el renglón. No hay un máximo de piezas escrito ni una holgura
// vertical nueva: el borde es "ahí empieza la fila siguiente", que es un hecho del papel. Una
// holgura en puntos sería la medición de hoy disfrazada de regla.
//
// DOS PASES, Y EL ORDEN ES LA DECISIÓN (la forma de §SD1 y de §B11-EST). El pase 1 absorbe HACIA
// ABAJO; el pase 2 HACIA ARRIBA, y **sólo donde el 1 no encontró nada**. De ahí sale que el pase 2
// no puede cambiar ni una lectura que el 1 ya resuelve — la misma garantía, otra vez, por
// construcción y no por disciplina.
//
// POR QUÉ HACE FALTA EL PASE 2, y es una MEDICIÓN del capitán, no una simetría por gusto: con el
// cambio puesto, sobre `captacion 2026-07` salieron **CERO filas reunidas**. La reunión hacia abajo
// ya cubría la forma `fecha+folio` ARRIBA (medido en vivo), así que lo que el documento tiene es la
// banda de la fecha ABAJO de su descripción — una celda alta cuyo par fecha+folio no está
// alineado con el primer renglón del texto. Era el hueco que este recibo DECLARÓ como no medido;
// la medición lo encontró.
//
// LA CABEZA DEL RENGLÓN ES LA BANDA QUE LO ABRE, no la más alta. Por eso el renglón reunido ordena
// PRIMERO las palabras del ancla y después el resto en orden de lectura: un predicado que exige la
// fecha al frente (los tres perfiles de fecha explícita) no la encontraría si la banda de la fecha
// quedara en medio. Para el pase 1 esto es IDÉNTICO a ordenar por (y, x) —el ancla ya es la banda
// más alta— así que no mueve nada de lo medido.
/**
 * ¿Es esta banda la MITAD de un renglón impreso que el segmentador partió? Si lo es, devuelve
 * el renglón REUNIDO. PURA. (recibo 0214)
 *
 * @param {Array<Array<{x,y,x2,texto}>>} filas bandas de UNA página, como las da `agruparFilas`
 * @param {number} i índice de la banda que abre el renglón
 * @param {object} jueces
 * @param {(tokens:string[])=>boolean} jueces.esMovimiento el predicado de fila del perfil
 * @param {(tokens:string[])=>boolean} jueces.abreMovimiento ¿esta banda ABRE un renglón? (la
 *   fecha al frente en los perfiles de fecha explícita). Es lo que marca dónde para la absorción.
 * @param {(palabras:Array<object>)=>string|null} [jueces.aceptar] veto del perfil sobre el
 *   renglón reunido, con MOTIVO. Devolver una cadena NIEGA la reunión; `null` la admite.
 * @returns {null | {ok:true, palabras, piezas:number, hacia:"abajo"|"arriba"} | {ok:false, motivo}}
 *   `null` = esta banda no es media fila (no hay nada que reunir, y no se dice nada: la inmensa
 *   mayoría de las bandas de un documento no lo son). `ok:false` = SÍ se completaba y el perfil
 *   la vetó — eso se CUENTA y se dice, porque es un renglón del banco que sigue sin entrar.
 */
export function reunirFilaPartida(filas, i, { esMovimiento, abreMovimiento, aceptar } = {}) {
  const ancla = filas?.[i];
  if (!Array.isArray(ancla) || ancla.length === 0) return null;
  const tokensAncla = ancla.map((w) => w.texto);
  // La garantía de no-regresión, escrita como guard y no como comentario: lo que ya se captura
  // no pasa por acá. Sin esta línea la reparación podría REESCRIBIR una fila buena.
  if (esMovimiento(tokensAncla)) return null;
  // Y sólo se reúne lo que ABRE un renglón: sin esto, cualquier banda de texto del documento
  // empezaría a aspirar a sus vecinas. Con el pase 2 ya NO es equivalente-por-construcción
  // —absorbiendo hacia arriba, una banda cualquiera podría formar una unión que pase— así que
  // este guard dejó de ser declarativo y carga peso.
  if (!abreMovimiento(tokensAncla)) return null;

  // EL RENGLÓN REUNIDO: el ancla PRIMERO (es la CABEZA — la banda que abre el movimiento) y el
  // resto en orden de lectura (y, x). Para el pase de ABAJO esto es idéntico a ordenar la unión
  // entera por (y, x), porque ahí el ancla ya es la banda más alta: el pase medido no se mueve.
  const ordenarResto = (lista) => [
    ...ancla.slice().sort((a, b) => a.y - b.y || a.x - b.x),
    ...lista.slice().sort((a, b) => a.y - b.y || a.x - b.x),
  ];

  // Recorre en UNA dirección acumulando bandas vecinas. Para en la primera que completa el
  // renglón, y se detiene —sin reunir nada— en la banda que abre el movimiento vecino.
  const barrer = (paso) => {
    const resto = [];
    for (let j = i + paso; j >= 0 && j < filas.length; j += paso) {
      const pieza = filas[j];
      if (!Array.isArray(pieza) || pieza.length === 0) continue;
      // AHÍ EMPIEZA OTRA FILA. Pasarse de este borde sería robarle piezas al movimiento vecino,
      // que es la forma de convertir un renglón perdido en DOS renglones falsos.
      if (abreMovimiento(pieza.map((w) => w.texto))) return null;
      resto.push(...pieza);
      const union = ordenarResto(resto);
      if (!esMovimiento(union.map((w) => w.texto))) continue;
      const veto = typeof aceptar === "function" ? aceptar(union) : null;
      if (veto) return { ok: false, motivo: veto };
      return { ok: true, palabras: union, piezas: Math.abs(j - i), hacia: paso > 0 ? "abajo" : "arriba" };
    }
    return null;
  };

  // DOS PASES, Y EL ORDEN ES LA DECISIÓN: el de ABAJO es el medido y gana; el de ARRIBA ocupa
  // sólo el hueco que el primero deja vacío, así que no puede mover nada que el primero resuelva.
  // Un veto del pase 1 TAMBIÉN corta: si el renglón se completaba hacia abajo y el perfil lo
  // rechazó, buscar la otra dirección sería darle una segunda oportunidad a una reunión que ya
  // fue juzgada — y acá no se elige entre dos lecturas, se niega.
  //
  // Y SI NINGUNA DIRECCIÓN LO COMPLETA, NO SE DEVUELVE `null`: se NOMBRA. Esta banda ABRE un
  // movimiento y no es candidata, o sea que el documento imprimió un renglón que el lector no
  // está entendiendo — exactamente lo que estuvo invisible hasta el recibo 0214. `null` queda
  // reservado para "esta banda no tiene nada que ver con esto", que es la inmensa mayoría.
  // De acá sale el instrumento: `no-se-completo` contra `columna-disputada:*` distingue "le faltan
  // piezas que no encuentro" de "las encontré y las rechacé", que son dos trabajos distintos.
  return barrer(1) ?? barrer(-1) ?? { ok: false, motivo: "no-se-completo" };
}

// ─── SPEC-F2§B11-PARTIDA (recibo 0234) — la fila de la TARJETA partida en dos bandas ───────────
//
// MEDIDO (2026-10-05, lectura Vision 600 de `santander-crédito` —la del refuerzo del detalle y la
// base de `ops/dev/corregir.sh manual … refuerzo`—, canal leak-safe: formas, coordenadas y la capa
// vectorial, ni un importe): en `Unique Rewards 2026-07` (dos filas) y en `likeu 2026-08` (una)
// la fila impresa sale en DOS bandas de `agruparFilas`. La de ARRIBA trae el importe (y en likeu
// también la descripción); la de ABAJO trae las fechas. Ninguna mitad es candidata —la de las
// fechas no cierra con un importe, la del importe no abre con una fecha— y la fila se pierde EN
// SILENCIO: ni `omitidas`, ni `perdidas`, sólo el lado de los cargos corto.
//
// EL DISPARADOR ES DEL MOTOR, LA CONDICIÓN ES NUESTRA. Vision da el `y` del TOPE del renglón que
// reconoce, y la caja del importe de esa celda le salió 3.4-3.5 pt más alta que la de las fechas
// (cruza la raya de arriba de su celda; en las filas que sí se leen la diferencia es ≤ 2.6). Con
// `tol = 3.0` en `agruparFilas`, eso es justo una banda de más. NO se toca la tolerancia: es la
// de TODOS los perfiles y lo que se ganaría acá se perdería en otro lado sin medición.
//
// NO SE REUSA `reunirFilaPartida` (la de débito), y está MEDIDO por qué: barre HACIA ABAJO primero,
// y en `Unique Rewards 2026-07` la banda de abajo de la primera fila partida es el IMPORTE DE LA
// SIGUIENTE — la reunión le habría pegado a una fila el monto de su vecina. Allá lo veta la
// disputa de columna (una cuenta trae tres columnas de importe); acá no hay qué disputar.
//
// LO QUE AUTORIZA LA UNIÓN ES LA TABLA QUE EL BANCO DIBUJA (§B11-GEO), no el cuadre ni una
// holgura. Las rayas se leen EXACTAS de la capa vectorial, sin OCR de por medio:
//   · las dos mitades caben en MEDIA CELDA: la separación de sus topes es menor que la mitad del
//     alto de la celda donde abre la fila (sus dos rayas horizontales). Dos filas distintas están
//     a una celda; dos mitades de una fila, a una fracción. MEDIA es el punto medio entre las dos
//     respuestas, no la medición de hoy (hoy: 3.5-4.7 pt contra celdas de 12);
//   · las dos mitades llenan COLUMNAS DISJUNTAS de la rejilla (las verticales dibujadas): una fila
//     tiene una celda por columna, así que dos piezas en la misma columna no son dos mitades;
//   · la pieza es la banda INMEDIATA de arriba, cae DENTRO de la rejilla y no abre un movimiento.
// Sin rayas no hay evidencia y no se reúne nada: ciego no es verde.
//
// SÓLO HACIA ARRIBA, porque es lo único medido (las tres filas: la pieza ARRIBA de las fechas).
// La otra dirección es un hueco DECLARADO, no un descuido. Y si la banda de encima de la pieza
// TAMBIÉN podría ser su dueña con la misma evidencia, no se elige: `pieza-disputada`.
//
// MISMA GARANTÍA QUE LAS DOS REPARACIONES HERMANAS: se niega sobre una fila que el perfil YA lee
// (con su propia reparación de la raya incluida), así que sólo convierte un no-candidato en
// candidato. El juez no cambia: una fila reunida mal es una fila de más en la Σ y el CUADRE
// —exacto, por los dos lados— la RECHAZA.

/** Los topes, columnas y celdas de la tabla dibujada, una vez por página (las rayas son de la página). */
const memoGeometriaDeRayas = new WeakMap();
function geometriaDeRayas(rayas) {
  if (!memoGeometriaDeRayas.has(rayas)) {
    memoGeometriaDeRayas.set(rayas, {
      rejillas: rejillasDePagina(rayas),
      horizontales: horizontales(fusionarColineales(rayas)),
    });
  }
  return memoGeometriaDeRayas.get(rayas);
}

/**
 * ¿Son estas dos bandas MITADES DE UN MISMO RENGLÓN de la tabla dibujada? PURA. Devuelve `null`
 * cuando la geometría lo autoriza y, si no, el MOTIVO (kebab) por el que no. Ver el bloque de
 * arriba (§B11-PARTIDA). Mira sólo cajas: no sabe qué dice ninguna palabra.
 *
 * @param {Array<{x,y,x2}>} abre  la banda que ABRE el renglón (la de la fecha)
 * @param {Array<{x,y,x2}>} pieza la banda que le aportaría lo que le falta
 * @param {Array} rayas las rayas de la MISMA página (`pagina.rayas`)
 * @returns {null|string}
 */
export function mitadesDeUnRenglon(abre, pieza, rayas) {
  if (!Array.isArray(rayas) || rayas.length === 0) return "sin-rejilla";
  const { rejillas, horizontales: hs } = geometriaDeRayas(rayas);
  const todas = [...abre, ...pieza];
  const rej = rejillas.find((r) => todas.every((w) => dentroDeLaRejilla(r, w)));
  if (!rej) return "fuera-de-la-rejilla";
  // LA CELDA DONDE ABRE EL RENGLÓN: las dos rayas horizontales que ATRAVIESAN la rejilla (el mismo
  // criterio con que `rejillasDePagina` cuenta sus renglones) alrededor del tope de la banda que abre.
  // `fusionarColineales` ya juntó los tramos de cada raya; un centro repetido no cambia cuáles dos
  // la encierran, así que no hace falta otra tolerancia acá.
  const yAbre = Math.min(...abre.map((w) => w.y));
  const ancho = rej.x2 - rej.x;
  const ys = hs.filter((h) => Math.min(h.x2, rej.x2) - Math.max(h.x, rej.x) >= FRACCION_DE_SOLAPE * ancho)
    .map((h) => (h.y + h.y2) / 2).sort((a, b) => a - b);
  const arriba = ys.filter((y) => y <= yAbre).pop();
  const abajo = ys.find((y) => y > yAbre);
  if (arriba === undefined || abajo === undefined) return "sin-celda";
  const topes = todas.map((w) => w.y);
  if (2 * (Math.max(...topes) - Math.min(...topes)) >= abajo - arriba) return "a-mas-de-media-celda";
  // UNA CELDA POR COLUMNA: la columna de una palabra es entre qué verticales dibujadas cae su centro.
  const columna = (w) => rej.columnas.filter((x) => x < (w.x + w.x2) / 2).length;
  const deAbre = new Set(abre.map(columna));
  if (pieza.some((w) => deAbre.has(columna(w)))) return "columna-compartida";
  return null;
}

/**
 * ¿Es esta banda la mitad de un renglón de TARJETA cuya otra mitad quedó en la banda de ARRIBA?
 * Si lo es, devuelve el renglón REUNIDO. PURA. (SPEC-F2§B11-PARTIDA)
 *
 * Misma forma de respuesta que `reunirFilaPartida`, para que el extractor, su instrumento y el
 * anuncio del CLI no necesiten saber cuál de las dos corrió.
 *
 * @param {Array<Array<{x,y,x2,texto}>>} filas bandas de UNA página, como las da `agruparFilas`
 * @param {number} i índice de la banda que ABRE el renglón
 * @param {object} jueces
 * @param {(palabras:Array<object>)=>boolean} jueces.seLee ¿el perfil ya lee esta fila como un
 *   movimiento, con su propia reparación incluida? Es el MISMO juez para el guard de no-regresión
 *   y para el renglón reunido.
 * @param {(tokens:string[])=>boolean} jueces.abreMovimiento ¿esta banda ABRE un renglón?
 * @param {Array} jueces.rayas las rayas de la página (`pagina.rayas`)
 * @returns {null | {ok:true, palabras, piezas:1, hacia:"arriba"} | {ok:false, motivo}}
 */
export function reunirPiezaDeArriba(filas, i, { seLee, abreMovimiento, rayas } = {}) {
  const ancla = filas?.[i];
  if (!Array.isArray(ancla) || ancla.length === 0) return null;
  if (typeof seLee !== "function" || typeof abreMovimiento !== "function") return null;
  const tokens = (banda) => banda.map((w) => w.texto);
  // La garantía de no-regresión, escrita como guard: lo que el perfil ya lee no pasa por acá.
  if (seLee(ancla)) return null;
  if (!abreMovimiento(tokens(ancla))) return null;
  // EL RENGLÓN REUNIDO SE LEE DE IZQUIERDA A DERECHA: las dos mitades son UNA línea impresa (caben
  // en media celda) y llenan columnas disjuntas, así que ordenar por `x` es ordenar por columna.
  // Las fechas son la primera columna de la tabla: siguen al frente.
  const reunido = (pieza) => [...ancla, ...pieza].sort((a, b) => a.x - b.x);
  const pieza = filas[i - 1];
  if (!Array.isArray(pieza) || pieza.length === 0 || abreMovimiento(tokens(pieza))) {
    return { ok: false, motivo: "no-se-completo" };
  }
  const palabras = reunido(pieza);
  if (!seLee(palabras)) return { ok: false, motivo: "no-se-completo" };
  const veto = mitadesDeUnRenglon(ancla, pieza, rayas);
  if (veto) return { ok: false, motivo: veto };
  // DOS DUEÑOS POSIBLES, NINGUNO ELEGIDO: si la banda de encima de la pieza también abre un renglón
  // que no se lee, y la MISMA evidencia la autoriza a quedarse con la pieza, la pieza no es de nadie.
  const otra = filas[i - 2];
  if (Array.isArray(otra) && otra.length && abreMovimiento(tokens(otra)) && !seLee(otra)
    && seLee([...otra, ...pieza].sort((a, b) => a.x - b.x)) && mitadesDeUnRenglon(otra, pieza, rayas) === null) {
    return { ok: false, motivo: "pieza-disputada" };
  }
  return { ok: true, palabras, piezas: 1, hacia: "arriba" };
}

// ─── SPEC-F2§B11-RAYA (recibo 0221) — el BORDE de la tabla leído como un glifo PEGADO al importe ─
//
// MEDIDO (capitán, 2026-10-04, `santander/Fiesta Rewards 2026-03`, lectura Vision 600 —la del
// refuerzo del detalle y la base de `ops/dev/corregir.sh manual … refuerzo`—): el lector capturó 33
// filas, `Σcargos-detalle=falta`, y contra el papel faltaban EXACTAMENTE DOS cargos: la ÚLTIMA
// fila de la tabla de la tarjeta titular y la ÚNICA fila de la tabla de una tarjeta adicional.
// Las dos tenían fecha, descripción, `$` e importe en su banda —ni el encabezado de la tabla
// siguiente ni el borde entre tablas se las comieron— y las dos traían el importe con forma
// `#.#/`: el motor leyó la raya VERTICAL derecha de la tabla como un `/` PEGADO al último dígito.
// La caja de esa palabra cruza la raya (que la capa vectorial del propio PDF declara EXACTA: la
// rejilla no pasa por el OCR, §B11-GEO), el último token deja de tener forma de IMPORTE y la fila
// se pierde EN SILENCIO: no es candidata, no cae en `omitidas` ni en `perdidas`, y el único
// síntoma es el lado de los cargos corto. Ninguna otra fila del documento traía el glifo, y la
// tabla de la otra adicional —que sí entraba— cerraba su importe ANTES de la raya.
//
// LA EVIDENCIA ES DEL DOCUMENTO, NO DE LA FORMA DEL TEXTO. Quitar «la basura no numérica» del
// final de un importe es la reparación por regla que este repo rechaza (0129): repara el caso fácil
// y miente en el difícil sin poder distinguirlos. Acá se distinguen: el glifo se quita SÓLO si cae
// sobre una raya vertical de la capa vectorial —la ranura del último carácter, derivada de la
// propia palabra, contiene la raya— y SÓLO si es uno de los glifos con que un motor lee una raya
// (`GLIFOS_DE_RAYA`, lista CERRADA y medida). Sin rayas (un perfil que no las lee, o un PDF sin
// capa vectorial) no hay evidencia y no se repara nada: ciego no es verde.
//
// NO ES UN MAPA LETRA→DÍGITO NI TOCA UN DÍGITO: se borra un carácter que no es dígito y que el
// documento declara como trazo. Si el glifo hubiera REEMPLAZADO un dígito (`12.3/`), lo que queda
// no tiene dos decimales, no es IMPORTE y la fila sigue fuera. Y el juez no cambia: una lectura que
// gana una fila así sólo entra si CUADRA EXACTO y cierran los dos lados.
//
// LA GARANTÍA DE NO-REGRESIÓN VIVE ACÁ, como en `reunirFilaPartida`: se niega sobre una fila que YA
// pasa el predicado, así que sólo puede convertir un no-candidato en candidato.

/**
 * Los glifos con que un motor de OCR lee una raya vertical. CERRADA y MEDIDA: `/` es como Vision
 * 600 leyó el borde derecho de la tabla pegado al importe (fiesta 2026-03, dos filas); `|` es como
 * tesseract lee las rayas verticales de ESTA MISMA tabla pegadas a los tokens que las tocan (mismo
 * documento, columnas de fecha). Un glifo nuevo entra con su medición, jamás por analogía.
 */
export const GLIFOS_DE_RAYA = Object.freeze(["/", "|"]);

/**
 * ¿Cierra esta fila con un importe al que el motor le PEGÓ la raya vertical de la tabla? Si es
 * así, devuelve la fila con ese glifo quitado. PURA. (SPEC-F2§B11-RAYA)
 *
 * @param {Array<{x,y,x2,texto}>} fila una banda de `agruparFilas`
 * @param {Array<{x,x2,y,y2,orientacion}>} rayas las rayas de la MISMA página (`pagina.rayas`)
 * @param {object} jueces
 * @param {(tokens:string[])=>boolean} jueces.esMovimiento el predicado de fila del perfil
 * @returns {null | {ok:true, palabras, glifo:string}} `null` = no hay nada que reparar (o no hay
 *   evidencia para hacerlo), que es la inmensa mayoría de las filas.
 */
export function cierreSobreRaya(fila, rayas, { esMovimiento } = {}) {
  if (!Array.isArray(fila) || fila.length === 0 || typeof esMovimiento !== "function") return null;
  if (!Array.isArray(rayas) || rayas.length === 0) return null;
  // La garantía de no-regresión, escrita como guard: lo que ya se captura no pasa por acá.
  if (esMovimiento(fila.map((w) => w.texto))) return null;
  const ultimo = fila[fila.length - 1];
  const texto = String(ultimo?.texto ?? "");
  if (texto.length < 2) return null;
  const glifo = texto[texto.length - 1];
  if (!GLIFOS_DE_RAYA.includes(glifo)) return null;
  const { x, x2, y } = ultimo;
  if (![x, x2, y].every(Number.isFinite) || !(x2 > x)) return null;
  // LA RANURA DEL GLIFO, derivada de la propia palabra (su ancho entre sus caracteres): no es una
  // holgura en puntos escrita a mano. La raya tiene que caer DENTRO de esa ranura y cubrir la
  // altura donde la palabra empieza.
  const ranura = (x2 - x) / texto.length;
  const sobreRaya = rayas.some((r) => r?.orientacion === "vertical"
    && [r.x, r.x2, r.y, r.y2].every(Number.isFinite)
    && r.x < x2 && r.x2 > x2 - ranura
    && r.y <= y && r.y2 >= y);
  if (!sobreRaya) return null;
  const palabras = [...fila.slice(0, -1), { ...ultimo, texto: texto.slice(0, -1) }];
  // Quitado el glifo, el PERFIL decide: si lo que queda no es un movimiento, no se repara nada.
  if (!esMovimiento(palabras.map((w) => w.texto))) return null;
  return { ok: true, palabras, glifo };
}

/**
 * ¿Hay DOS importes disputando una MISMA columna de la tabla? PURA. (recibo 0214)
 *
 * Es el veto de `santander-débito` sobre un renglón reunido, y existe porque
 * `importesPorColumna` se queda con el PRIMERO de cada columna: sin preguntar esto, una reunión
 * que junta dos saldos (o dos depósitos) elige uno EN SILENCIO. Acá no se elige — se niega.
 *
 * NO se le pregunta a las filas que ya se capturan: aplicárselo las volvería más estrictas, y
 * este cambio no endurece ningún juez. Sólo juzga lo que la reunión acaba de armar.
 *
 * @returns {string[]} las columnas disputadas, de haberlas (vacío = ninguna)
 */
export function columnasDisputadas(palabras, cols) {
  const n = { deposito: 0, retiro: 0, saldo: 0 };
  for (const w of palabras || []) {
    if (formaToken(w.texto) !== "IMPORTE") continue;
    if (parseImporteACentavos(w.texto) === null) continue;
    n[columnaDeImporte(w.x2, cols)] += 1;
  }
  return Object.keys(n).filter((k) => n[k] > 1);
}

const RE_IMPORTE = /^\$?\s?-?\d{1,3}(?:,\d{3})*\.\d{2}-?$|^\$?\s?-?\d+\.\d{2}-?$/;
const RE_DD = /^\d{1,2}$/;
// Un porcentaje NO es un importe. Sin esta forma, `53.97%` quedaba invisible (TXT) y
// `53.97` a secas se hacía pasar por monto — pudiendo colarse en la búsqueda de la
// ecuación de totales y bendecir un perfil con una cuádrupla falsa (riesgo A5).
const RE_PORCENTAJE = /^\d{1,3}(?:[.,]\d{1,4})?\s?%$/;

/** Forma de un token: vocabulario cerrado, apto para diagnóstico leak-safe. */
export function formaToken(t) {
  if (RE_PORCENTAJE.test(t)) return "PORCENTAJE";
  if (RE_IMPORTE.test(t)) return "IMPORTE";
  if (RE_DD.test(t)) return "DD";
  if (/^\d+$/.test(t)) return "NUM";
  return "TXT";
}

/** Firma de una fila = formas, colapsando TXT consecutivos. NUNCA contiene contenido. */
export function firmaFila(tokens) {
  const out = [];
  for (const t of tokens.map(formaToken)) {
    if (out.length && out[out.length - 1] === t && t === "TXT") continue;
    out.push(t);
  }
  return out.join("|");
}

/** Porcentaje textual → número, o null. Acepta `53.97%`, `53,97 %`, `75%`. */
export function parsePorcentaje(raw) {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!RE_PORCENTAJE.test(s)) return null;
  const n = Number(s.replace("%", "").replace(",", ".").trim());
  return Number.isFinite(n) ? n : null;
}

/** Importe textual → centavos enteros, o null. Acepta `$1,234.56`, `1234.56-`, `-1,234.56`. */
export function parseImporteACentavos(raw) {
  if (raw == null) return null;
  let s = String(raw).trim().replace(/\s/g, "");
  if (!RE_IMPORTE.test(s)) return null;
  let neg = false;
  if (s.endsWith("-")) { neg = true; s = s.slice(0, -1); }
  s = s.replace(/^\$/, "");
  if (s.startsWith("-")) { neg = true; s = s.slice(1); }
  s = s.replace(/^\$/, "").replace(/,/g, "");
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  const c = Math.round(n * 100);
  return neg ? -c : c;
}

// SPEC-F2§B11-CF3 — MILES CON PUNTO: la coma de miles leída como punto (`1.234.56`).
//
// MEDIDO (scout 2026-10-04, los 9 meses pendientes de esta familia × 2 lecturas): Vision a
// 600 dpi —el refuerzo del detalle— lee una vez la coma de miles de un PAGO como punto. La fila
// tiene fecha y descripción legibles, pero su último token no tiene forma de `IMPORTE`, así que
// deja de ser candidata y el lado de los abonos se queda corto sin un solo síntoma.
//
// LA FORMA ES INEQUÍVOCA, y por eso no es adivinar: la COLA de dos decimales (`.\d{2}`) sólo
// puede ser el separador decimal, y cada grupo intermedio de EXACTAMENTE tres dígitos sólo
// puede ser un separador de miles. `123.45` no entra (no hay grupo de miles: ya es un importe
// legal); `1.23.45`, `1.2345.67` y `1.234.5` no entran (un grupo que no mide tres no es miles).
// Se REPONE la coma y el importe vuelve a pasar por `RE_IMPORTE`/`parseImporteACentavos`, que
// NO se tocan: deciden qué es un movimiento en TODOS los perfiles.
//
// NO ES UN MAPA LETRA→DÍGITO: los dígitos son los que el motor leyó; sólo se interpreta el
// separador. Un `O` o una `S` donde va un dígito sigue sin ser importe. Y el juez no cambia: una
// lectura que gana una fila así sólo entra si CUADRA EXACTO y cierran los dos lados.
//
// Lo consume SÓLO el lector de fila de `santander-crédito` (lista cerrada por perfil, igual que
// sus hermanas): que otro emisor comparta el daño es una MEDICIÓN, no una analogía.
const RE_MILES_CON_PUNTO = /^(\$?\s?-?)(\d{1,3}(?:\.\d{3})+)(\.\d{2}-?)$/;

/**
 * `1.234.56` → `1,234.56` (y `$12.345.67` → `$12,345.67`); cualquier otra cosa → null. PURA.
 * @returns {string|null} el token con la coma de miles repuesta, o null si no tiene esa forma.
 */
export function importeConMilesConPunto(raw) {
  if (raw == null) return null;
  const m = RE_MILES_CON_PUNTO.exec(String(raw).trim());
  if (!m) return null;
  const repuesto = `${m[1]}${m[2].replace(/\./g, ",")}${m[3]}`;
  return RE_IMPORTE.test(repuesto.replace(/\s/g, "")) ? repuesto : null;
}

/** El texto de un token tal como lo lee el lector de `santander-crédito` (CF3). PURA. */
function textoDeImporteSantanderCredito(t) {
  return importeConMilesConPunto(t) ?? t;
}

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
const MES_BBVA = { ENE: 1, FEB: 2, MAR: 3, ABR: 4, MAY: 5, JUN: 6, JUL: 7, AGO: 8, SEP: 9, OCT: 10, NOV: 11, DIC: 12 };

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

// Vision puede devolver homoglifos cirílicos dentro del MES de santander-crédito aunque la
// forma visual siga siendo `DD-MMM-YYYY`. Este lector queda AISLADO en ese perfil: BBVA,
// santander-débito y HSBC siguen exigiendo ASCII exacto mediante `parseFechaBBVA`.
//
// La normalización no decide qué mes quiso decir el OCR. Sólo traduce glifos de forma cerrada y
// entrega el resultado al vocabulario `MES_BBVA`; si no forma uno de sus doce meses, se niega.
//
// UN GLIFO PUEDE SER HOMOGLIFO DE MÁS DE UNA LETRA, y por eso cada entrada es una LISTA. El `1` es
// la `I` de `Dic` y también la `l` de `Jul`: estos estados imprimen el mes en mayúscula-minúscula
// (`Jul`), y una `l` minúscula leída como `1` es el homoglifo clásico. MEDIDO (2026-10-04,
// `santander/likeu 2026-07`, lectura Vision 600 —el refuerzo y la base de `ops/dev/corregir.sh manual
// … refuerzo`—): la ÚLTIMA fila de la tabla titular traía el mes de su PRIMERA fecha como
// mayúscula, minúscula y el dígito `1` (confianza 50; los otros 108 meses del documento salieron
// mayúscula-minúscula-minúscula), con la SEGUNDA fecha de la MISMA fila limpia y del mismo mes.
// Con `1`→`I` solamente el mes no existía, la fila no era candidata y se perdía EN SILENCIO (ni
// `omitidas` ni `perdidas`), con el lado de los cargos corto como único síntoma. No era la raya
// de la tabla (§B11-RAYA): el importe de esa fila ya tenía forma de IMPORTE.
//
// UNA LETRA MÁS NO ABRE EL VOCABULARIO: se prueban SÓLO las letras declaradas para cada glifo, y
// el resultado vale SÓLO si forma EXACTAMENTE UN mes de `MES_BBVA`. Cero ⇒ se niega, como
// siempre; dos o más ⇒ AMBIGUO, también se niega: elegir uno sería decidir qué mes quiso decir el
// OCR. Con los doce meses de hoy ninguna entrada es ambigua (hay test que lo barre), y la guarda
// es para la PRÓXIMA letra que se agregue, que entra con su medición y jamás por analogía.
export const HOMOGLIFOS_MES_SANTANDER_CREDITO = Object.freeze({
  "А": Object.freeze(["A"]), "а": Object.freeze(["A"]), "М": Object.freeze(["M"]), "м": Object.freeze(["M"]),
  "0": Object.freeze(["O"]), "1": Object.freeze(["I", "L"]), "6": Object.freeze(["G"]),
});

/**
 * El mes de tres letras que un texto con homoglifos forma, o null. PURA.
 *
 * Prueba cada combinación de las letras DECLARADAS para sus glifos (un carácter fuera del mapa se
 * queda como está) y devuelve el mes en mayúsculas SÓLO si las combinaciones forman EXACTAMENTE UN
 * mes de `MES_BBVA`. Ninguno o más de uno ⇒ null. Sólo cuenta una combinación de TRES letras
 * ASCII, filtrada ANTES de pasarla a mayúsculas: el case mapping de Unicode traduciría glifos que
 * NO están en el mapa (`ı`→`I`, `ſ`→`S`) y abriría el vocabulario por la puerta de atrás.
 *
 * @param {string} mes los tres caracteres del mes tal como los leyó el OCR
 * @param {Record<string, readonly string[]>} [mapa] el mapa cerrado (inyectable sólo para el test)
 * @returns {string|null}
 */
export function mesPorHomoglifos(mes, mapa = HOMOGLIFOS_MES_SANTANDER_CREDITO) {
  let combinaciones = [""];
  for (const c of String(mes ?? "")) {
    const letras = mapa[c] ?? [c];
    combinaciones = combinaciones.flatMap((p) => letras.map((l) => p + l));
  }
  const meses = new Set(
    combinaciones.filter((s) => /^[A-Za-z]{3}$/.test(s)).map((s) => s.toUpperCase()).filter((s) => MES_BBVA[s]),
  );
  return meses.size === 1 ? [...meses][0] : null;
}

/** Fecha del renglón Vision de santander-crédito → fecha explícita o null. */
export function parseFechaSantanderCredito(token) {
  const exacta = parseFechaBBVA(token);
  if (exacta) return exacta;
  const m = /^\[?(\d{1,2})-([^\s-]{3})-(\d{4})$/.exec(String(token || "").trim());
  if (!m) return null;
  const mes = mesPorHomoglifos(m[2]);
  return mes ? parseFechaBBVA(`${m[1]}-${mes}-${m[3]}`) : null;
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
function esMovimientoGenerico(tokens, minTokens = 3) {
  if (tokens.length < minTokens) return false;
  const formas = tokens.map(formaToken);
  if (formas[0] !== "DD") return false;
  if (formas[formas.length - 1] !== "IMPORTE") return false;
  return formas.slice(1, -1).includes("TXT");
}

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

// ─── SPEC-F1§A2 — santander-débito: la fila de movimiento de una CUENTA ────────────────────
// Silueta CALIBRADA contra los 14 estados reales por el canal leak-safe (recibo 0113), jamás
// de memoria. La fila arranca con una fecha EXPLÍCITA `DD-MMM-YYYY` —el mismo token compuesto
// de BBVA, así que `parseFechaBBVA` se reusa y NO hay mes que inferir contra un corte— sigue
// con el folio, la descripción, y cierra con los importes.
//
// POR QUÉ NO SE EXIGE "…|IMPORTE|IMPORTE": porque la firma NO ES ESTABLE ENTRE MESES. Medido:
// en abril la firma dominante es `TXT|NUM|TXT|IMPORTE|IMPORTE` (×24) y en junio es
// `TXT|IMPORTE|IMPORTE` (×32) — la diferencia es sólo si el OCR leyó el folio como dígitos
// puros, porque `firmaFila` colapsa los TXT contiguos. Un predicado anclado a una firma se
// habría calibrado contra un mes y se habría roto en otro EN LA DIRECCIÓN QUE TRANQUILIZA:
// menos filas capturadas, sin error. La fecha explícita es la que no se mueve.
function esMovimientoSantanderDebito(tokens, minTokens = 3) {
  if (tokens.length < minTokens) return false;
  if (!parseFechaBBVA(tokens[0])) return false;
  if (!tokens.some((t) => formaToken(t) === "IMPORTE")) return false;
  // una descripción: algún TXT después de la fecha que no sea el folio (NUM puro)
  return tokens.slice(1).some((t) => formaToken(t) === "TXT");
}

// ─── SPEC-F2§H1 — hsbc: la fila del DESGLOSE DE MOVIMIENTOS ────────────────────────────────
// Silueta CALIBRADA contra los 8 estados reales por el canal leak-safe (formas, coordenadas y
// conteos), jamás de memoria. El encabezado que el documento imprime es
// `FECHA DE LA OPERACIÓN · FECHA DE CARGO · DESCRIPCIÓN DEL MOVIMIENTO · MONTO`: dos fechas
// EXPLÍCITAS `DD-MMM-YYYY` —el mismo token compuesto de bbva, así que `parseFechaBBVA` se
// reusa y no hay mes que inferir contra un corte— y UN importe al final.
//
// POR QUÉ SE EXIGE EXACTAMENTE UN IMPORTE: porque las filas fechadas del documento son DOS
// TABLAS distintas. Además del desglose llano, HSBC imprime la tabla de compras a meses, cuyas
// filas TAMBIÉN abren con `DD-MMM-YYYY` pero traen 3 o 5 importes (monto original, saldo,
// parcialidad…) y un PORCENTAJE. Medido sobre los 8 estados, esas filas caen en x2 ≈ 456-470 y
// las del desglose en x2 ≈ 519-553. Un predicado que sólo pidiera "fecha al frente + algún
// importe" se llevaría la tabla de meses DENTRO de la suma de movimientos, y el cuadre
// descuadraría por una sobre-captura que nadie nombró. El conteo de importes las separa sin
// depender de una `x` fija, que sería la medición de hoy disfrazada de regla.
//
// CALIBRADA PERO NO CABLEADA: `PERFILES.hsbc` NO la declara como `esMovimiento`, y el porqué
// (cuatro mediciones) está escrito en el perfil. Vive acá exportada y con contrato ejecutable
// para que el día que la LECTURA del desglose esté a la altura, cablearla sea una línea y no
// una recalibración. Un predicado correcto sobre una lectura rota captura de menos EN SILENCIO,
// que es la dirección que tranquiliza.
/**
 * SPEC-F2§H1 — UNA sola derivación del alcance del desglose por documento.
 *
 * `PERFILES.hsbc` la consulta TRES veces por corrida (`calibrar`, `inicioDeDetalle`,
 * `limiteDeDetalle`) porque `extraerMovimientos` pregunta las tres cosas por caminos
 * distintos. Sin esta memoria habría tres recorridos del documento y —lo que importa— tres
 * respuestas que podrían discrepar el día que la derivación deje de ser determinista. La clave
 * es el ARREGLO de páginas, así que dos lecturas distintas del mismo archivo no se pisan.
 *
 * La declaración vive abajo (`alcanceDelDesgloseHSBC`); esto es sólo su caché.
 */
const memoAlcanceHSBC = new WeakMap();
function alcanceHSBC(paginas) {
  if (!memoAlcanceHSBC.has(paginas)) memoAlcanceHSBC.set(paginas, alcanceDelDesgloseHSBC(paginas));
  return memoAlcanceHSBC.get(paginas);
}

export function esMovimientoHSBC(tokens, minTokens = 4) {
  if (tokens.length < minTokens) return false;
  if (!parseFechaBBVA(tokens[0])) return false;
  return tokens.filter((t) => formaToken(t) === "IMPORTE").length === 1;
}

// ─── SPEC-F2§B11 — santander-crédito: la fila de movimiento de una TARJETA ──────────────────
// Silueta CALIBRADA contra los 21 estados reales por el canal leak-safe, jamás de memoria.
// La fila arranca con una fecha EXPLÍCITA `DD-MMM-YYYY` (el token compuesto que ya leen bbva y
// santander-débito), sigue con la fecha de aplicación y la descripción, y cierra con el importe.
//
// POR QUÉ LA FECHA Y NO LA FIRMA — la lección de 0113, remedida acá: la firma dominante de las
// filas con importe es `TXT|IMPORTE` en los TRES productos (125 de Fiesta, 60 de likeu, 144 de
// Unique), y esa firma la comparten los renglones del resumen y de las leyendas, que NO son
// movimientos. Un predicado por firma habría capturado el estado entero. La fecha explícita es
// lo único que separa un movimiento de un renglón de texto legal con un importe al lado.
//
// LO QUE ESTE PREDICADO NO HACE CON LA LECTURA DEFAULT, MEDIDO Y DECLARADO: en `likeu` captura
// CERO filas a 300 Y a 450 dpi con el `psm` default (6) — ese producto no imprime una sola fecha
// `DD-MMM-YYYY` legible en una fila con importe con esa segmentación (0120/0131, remedido en 0208:
// 0 filas y 0 renglones de pie en 8 de 9). El estado sale con `sin-movimientos-reconocidos`, que
// es un rechazo NOMBRADO y no un cero silencioso. La cura NO es aflojar este predicado: es la
// SEGMENTACIÓN, y se declara por producto en `psmOcrPorProducto` (medido en 0208: con `psm 11`
// likeu da 22-40 filas y su pie en los 9).
function esMovimientoSantanderCredito(tokens, minTokens = 3) {
  if (tokens.length < minTokens) return false;
  if (!parseFechaSantanderCredito(tokens[0])) return false;
  // CF3: un importe con miles con PUNTO también cierra la fila (ver `importeConMilesConPunto`).
  // SÓLO el ÚLTIMO token —la posición del importe— se reinterpreta, y es la garantía de
  // no-regresión: una fila que hoy se captura ya cierra con un `IMPORTE` legal, sobre el que la
  // reinterpretación es la identidad; los tokens del medio no se tocan, así que ninguna
  // descripción ni ninguna columna de una fila que hoy entra puede cambiar.
  if (formaToken(textoDeImporteSantanderCredito(tokens[tokens.length - 1])) !== "IMPORTE") return false;
  // una descripción: algún TXT que no sea la segunda fecha
  return tokens.slice(1, -1).some((t) => formaToken(t) === "TXT" && !parseFechaSantanderCredito(t));
}

// SPEC-F2§B11-FNL (recibo 0225) — LA FILA QUE SE PERDÍA EN SILENCIO PORQUE SU FECHA LLEGÓ DAÑADA.
//
// `esMovimientoSantanderCredito` exige una fecha LEGIBLE al frente, y es correcto: sin fecha no hay
// movimiento que fechar. Pero cuando el OCR daña ese token, la fila no era candidata, ni omitida,
// ni perdida: DESAPARECÍA, y el lado del cuadre al que pertenecía quedaba corto sin un solo renglón
// que lo explicara. MEDIDO (canal leak-safe, Fiesta 2026-01, 2026-10-04): cuatro filas del detalle
// —el PAGO POR TRANSFERENCIA entre ellas— con la fecha de operación en las formas `9a-AAA-9999`
// (una letra donde va un dígito del día) y `999-AAA-9999` (tres dígitos), y la de aplicación con
// una raya pegada (`|99-AAA-9999`). El síntoma era «cero filas pago/crédito», que se leyó como un
// SIGNO perdido; la fila no había llegado ni a que alguien le preguntara la clase.
//
// LO QUE ESTO HACE ES NOMBRARLA, Y NADA MÁS: la fila sale OMITIDA `fecha-no-legible` con su ref
// (el carril manual la lista; el dry-run la cuenta). NO se repara la fecha —un glifo confundido no
// se adivina—, NO entra a ninguna suma y NO se le pregunta la clase. La garantía de no-regresión es
// por construcción: el hook sólo se consulta donde `esMovimiento` ya dijo NO, y su primera
// condición (la fecha NO se lee) es la negación exacta de la de `esMovimiento`.

/**
 * ¿Tiene `token` la FORMA de la fecha `DD-MMM-YYYY` de este emisor sin que el lector la pueda leer?
 * Tres partes con guion (1-3 · 3 · 4-5 caracteres), algún dígito en el día y al menos tres en el
 * año. Una fecha LEGIBLE devuelve `false`: ésa es de `parseFechaSantanderCredito`, no un daño.
 * Ninguna parte se interpreta: la forma sólo dice «acá había una fecha», jamás cuál.
 */
export function formaDeFechaIlegible(token) {
  if (typeof token !== "string") return false;
  const t = token.trim();
  if (parseFechaSantanderCredito(t)) return false;
  const m = /^([^\s-]{1,3})-([^\s-]{3})-([^\s-]{4,5})$/.exec(t);
  if (!m) return false;
  return /\d/.test(m[1]) && (m[3].match(/\d/g) || []).length >= 3;
}

/**
 * ¿Es esta fila un movimiento de `santander-crédito` en TODO salvo en que su fecha no se lee?
 * Es `esMovimientoSantanderCredito` con la primera condición NEGADA (la fecha tiene forma y no se
 * lee) y la descripción más estricta: una palabra con letras que no sea otra fecha, legible o no —
 * un `|` suelto (la raya leída como glifo) no describe nada.
 */
export function filaConFechaIlegibleSantanderCredito(tokens, minTokens = 3) {
  if (!Array.isArray(tokens) || tokens.length < minTokens) return false;
  if (!formaDeFechaIlegible(tokens[0])) return false;
  if (formaToken(textoDeImporteSantanderCredito(tokens[tokens.length - 1])) !== "IMPORTE") return false;
  return tokens.slice(1, -1).some((t) => formaToken(t) === "TXT" && !parseFechaSantanderCredito(t)
    && !formaDeFechaIlegible(t) && /\p{L}{2,}/u.test(t));
}

/**
 * SPEC-F2§B11 — ¿dónde termina el detalle que el pie de totales TOTALIZA?
 *
 * Lo declara el propio documento: en la fila donde imprime `TOTAL DE CARGOS` / `TOTAL DE
 * ABONOS`. MEDIDO sobre los 21 estados: después de ese pie viene la sección de COMPRAS Y
 * CARGOS DIFERIDOS A MESES, con su propio encabezado (que trae columna de FOLIO) y filas de la
 * MISMA FORMA — fecha `DD-MMM-YYYY` al frente e importe al final. Nada en la forma de esas
 * filas las distingue: si el lector no supiera dónde para, las sumaría al cuadre y el estado
 * saldría con `Σcargos SOBRA` todos los meses. Medido en vivo antes de este guard: doc 1 sumaba
 * 1 fila de más, doc 5 sumaba 3.
 *
 * Y no es que sobren en el ledger por casualidad: son OTRO BUCKET. `SALDO DEUDOR TOTAL` =
 * `PAGO PARA NO GENERAR INTERESES` + `SALDO A MESES`, y el componente a meses viaja en la
 * aserción (`saldo_a_meses`, la misma modelación que bbva desde la migración 0017), no como
 * transacciones del periodo. Contarlas como cargos del mes sería contarlas DOS VECES.
 *
 * @returns {{pagina:number, fila:number}|null} la primera fila FUERA de alcance, o null si el
 *   documento no imprimió pie (⇒ sin límite; el bloque de totales va a fallar igual, y con su
 *   propio motivo, que es el que hay que leer).
 */
export function limiteDetalleSantanderCredito(paginas) {
  // Las DOS preguntas sobre el pie son distintas, y se contestan distinto A PROPÓSITO:
  //   · ¿DÓNDE lo imprime el documento? → esta función, el ALCANCE. Tiene que reconocer TODAS
  //     las redacciones: una que no reconozca deja el alcance ABIERTO, y entonces la sección
  //     A MESES —que viene DESPUÉS del pie y que el pie NO totaliza— se cuela entera en el
  //     cuadre. MEDIDO (recibo 0131): en los estados que dicen `TOTAL CARGOS` el límite salía
  //     `null` y se omitían CERO filas, contra las 2 que sí se omiten en uno que dice
  //     `TOTAL DE CARGOS`. La sobre-captura se lee después como daño de lectura del detalle.
  //   · ¿QUÉ DICE? → `localizarTotalesSantanderCredito`, que LEE sus importes y alimenta al
  //     juez. Ése sigue ESTRICTO: ensancharlo está medido y RECHAZADO (recibo 0120).
  // El defecto era usar acá la definición del otro. Las dos redacciones son MUTUAMENTE
  // EXCLUYENTES por documento (medido), así que reconocer las dos no puede adelantar el
  // límite de un estado que ya lo encontraba.
  //
  // Se DERIVA de `REDACCIONES_DE_PIE` en vez de escribirse aparte: una lista escrita dos veces es
  // el defecto de arriba puesto de nuevo. Y NOMBRA EL PIE, no "cualquier total" — un `/^total/`
  // cortaría el detalle en el primer renglón que empiece con TOTAL, antes de que empiece.
  for (const pg of paginas) {
    const filas = agruparFilas(pg.palabras);
    for (let i = 0; i < filas.length; i++) {
      const t = normalizarTexto(filas[i].map((w) => w.texto).join(" ")).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
      if (REDACCIONES_DE_PIE.some((v) => v.re.test(t))) return { pagina: pg.numero, fila: i };
    }
  }
  return null;
}

/**
 * SPEC-F1§A2 — las COLUMNAS del detalle, leídas del ENCABEZADO del propio documento.
 *
 * El estado imprime `FECHA FOLIO DESCRIPCION DEPOSITO RETIRO SALDO`, y ahí está lo que al
 * XML del banco le falta y a este documento le sobra: **de qué lado cae el dinero**. Un
 * depósito y un retiro son dos COLUMNAS, no un signo; el importe se imprime positivo en las
 * dos. Sin esta calibración el signo habría que adivinarlo, y un depósito entrando como
 * retiro es el defecto del recibo 0101 al revés.
 *
 * Se lee del DOCUMENTO y no se escribe como constante a propósito: una `x` fija sería una
 * medición de hoy disfrazada de regla. Medido sobre los 14 estados, el encabezado aparece en
 * TODOS y sus columnas caen en la misma `x` — pero eso es un hecho del documento, y el
 * documento es quien lo dice en cada corrida.
 *
 * FAIL-CLOSED: sin encabezado no hay columnas, sin columnas no hay signo, y sin signo NO SE
 * INGIERE. Devolver "todo depósito" convertiría el estado entero en dinero entrante.
 *
 * @returns {{ok:true, deposito:number, retiro:number, saldo:number, pagina:number, fila:number} | {ok:false, motivo:string}}
 */
export function columnasSantanderDebito(paginas) {
  for (const pg of paginas) {
    const filas = agruparFilas(pg.palabras);
    for (let i = 0; i < filas.length; i++) {
      const enc = columnasDeLaFilaSantanderDebito(filas[i]);
      if (enc) return { ok: true, ...enc, pagina: pg.numero, fila: i };
    }
  }
  return { ok: false, motivo: "encabezado-de-columnas-ausente" };
}

/**
 * ¿Es ESTE renglón el encabezado `… DEPÓSITO RETIRO SALDO` del débito? Devuelve sus tres bordes o
 * null. UNA definición: la usan `columnasSantanderDebito` (el primero del documento) y el sondeo de
 * transferencias (recibo 0325), que necesita reconocer el encabezado REPETIDO de cada página.
 */
export function columnasDeLaFilaSantanderDebito(fila) {
  const enc = {};
  for (const w of fila) {
    const t = normalizarTexto(w.texto).replace(/[^a-z]/g, "");
    if (t === "deposito" || t === "depositos") enc.deposito ??= w.x2;
    else if (t === "retiro" || t === "retiros") enc.retiro ??= w.x2;
    else if (t === "saldo") enc.saldo ??= w.x2;
  }
  return enc.deposito != null && enc.retiro != null && enc.saldo != null
    && enc.deposito < enc.retiro && enc.retiro < enc.saldo ? enc : null;
}

/**
 * ¿DÓNDE cierra la cuenta su tabla de movimientos? (hook `limiteDeDetalle`, la forma de bbva §D1).
 *
 * MEDIDO (informe `finanzas-corriente-filas-de-mas`): el estado de `corriente` es la carátula de
 * TRES productos —la cuenta, un fondo a la vista y un pagaré— y cada uno imprime su tabla de
 * detalle con el MISMO encabezado `FECHA FOLIO DESCRIPCIÓN DEPÓSITO RETIRO SALDO`. Sin límite,
 * las filas de las otras dos tablas entraban como movimientos de la cuenta; cuando el fondo abre y
 * cierra el mes en cero su tabla suma NETO CERO y el cuadre no lo veía.
 *
 * EL LÍMITE LO DECLARA EL DOCUMENTO: el primer renglón que ABRE con `TOTAL` y trae un importe,
 * DESPUÉS del MISMO encabezado que calibró las columnas (`columnasSantanderDebito` devuelve dónde
 * lo halló: una etiqueta, dos preguntas). Así un `TOTAL` de la portada no puede cerrar una tabla
 * que todavía no empezó. Se reconoce por FORMA, jamás por el nombre comercial del producto.
 *
 * Lo de después NO se pierde: `extraerMovimientos` lo omite con `fuera-del-detalle-cuadrable` y
 * lo guarda en el cajón (`no-establecida`). Pie no hallado ⇒ `null` ⇒ el alcance abierto de
 * siempre; el respaldo fail-closed es la compuerta de LOS DOS LADOS de `ingesta-pdf` (§6.2).
 */
export function limiteDetalleSantanderDebito(paginas) {
  const encabezado = columnasSantanderDebito(paginas);
  if (!encabezado.ok) return null;
  for (const pg of paginas) {
    if (pg.numero < encabezado.pagina) continue;
    const filas = agruparFilas(pg.palabras);
    for (let i = 0; i < filas.length; i++) {
      if (pg.numero === encabezado.pagina && i <= encabezado.fila) continue;
      if (esRenglonDePie(filas[i])) return { pagina: pg.numero, fila: i };
    }
  }
  return null;
}

/**
 * ¿A qué columna pertenece un importe? Al borde derecho MÁS CERCANO de las tres etiquetas.
 * Se comparan las TRES (no un umbral entre dos): así el saldo corrido jamás se hace pasar por
 * un retiro, que es el vecino que tiene al lado.
 */
export function columnaDeImporte(x2, cols) {
  const d = Math.abs(x2 - cols.deposito), r = Math.abs(x2 - cols.retiro), s = Math.abs(x2 - cols.saldo);
  if (d <= r && d <= s) return "deposito";
  if (r <= s) return "retiro";
  return "saldo";
}

/** Los importes de una fila, ya reparados por columna. */
function importesPorColumna(palabras, cols) {
  const out = { deposito: null, retiro: null, saldo: null };
  for (const w of palabras) {
    if (formaToken(w.texto) !== "IMPORTE") continue;
    const c = parseImporteACentavos(w.texto);
    if (c === null) continue;
    const col = columnaDeImporte(w.x2, cols);
    if (out[col] === null) out[col] = c;
  }
  return out;
}

/**
 * Conserva la MITAD que necesita el carril manual cuando el token del importe no parseó:
 * el texto crudo y la dirección declarada por su columna. Sólo mira palabras con forma de
 * número dañado (algún dígito y separador decimal) dentro de DEPÓSITO/RETIRO; una descripción
 * o el saldo corrido no pueden decidir el signo. Ambigüedad ⇒ null, fail-closed.
 */
export function importeNoParseableSantanderDebito(palabras, cols) {
  const paso = cols.retiro - cols.deposito;
  const inicioImportes = cols.deposito - paso / 2;
  const candidatas = (palabras || []).filter((w) => {
    if (!Number.isFinite(w?.x2) || w.x2 < inicioImportes) return false;
    if (formaToken(w.texto) === "IMPORTE" || parseImporteACentavos(w.texto) !== null) return false;
    if (!/\d/.test(w.texto) || !/[.,]/.test(w.texto)) return false;
    const columna = columnaDeImporte(w.x2, cols);
    return columna === "deposito" || columna === "retiro";
  });
  if (candidatas.length !== 1) return null;
  const w = candidatas[0];
  const columna = columnaDeImporte(w.x2, cols);
  return { direccion: columna === "deposito" ? "abono" : "cargo", texto: w.texto };
}

// ── LAS COLUMNAS DE UNA TABLA CUALQUIERA, LEÍDAS DE SU PROPIO ENCABEZADO (SPEC-F2§D1) ────────
//
// `columnasSantanderDebito` (arriba) resuelve el mismo problema para UNA tabla conocida: busca
// tres etiquetas que sabe de antemano. Esto es el caso general, y hace falta para las tablas que
// el documento imprime DESPUÉS de su pie: ahí no sabemos qué columnas hay — nos las tiene que
// decir el encabezado, que es lo único que las declara.
//
// LO QUE NO SE ESCRIBE ACÁ, Y ES EL PUNTO ENTERO: NI UNA COORDENADA. Los dos números de abajo no
// son posiciones, son HUECOS TIPOGRÁFICOS (cuánto separa una columna de la siguiente, cuánta
// holgura tiene un token contra el borde de la suya). Una `x` escrita sería la medición de hoy
// disfrazada de regla, y el día que el banco mueva la tabla seguiría dando un número — el peor
// fallo posible, porque parece que funciona. Que estos derivados se MUEVEN con el documento es
// lo que fija su test: se corre la página entera y la columna sigue siendo la misma.

/** Hueco máximo entre dos palabras de la MISMA columna del encabezado (pt). No es una posición. */
export const SEPARACION_DE_COLUMNA = 6;

/** Holgura de un token contra el borde de su columna (pt). Tampoco es una posición. */
export const HOLGURA_DE_COLUMNA = 3;

/**
 * Las COLUMNAS que declara un encabezado, derivadas de sus propias palabras. PURA.
 *
 * Se agrupan las palabras cuyos intervalos `[x, x2]` se solapan o distan menos de
 * `SEPARACION_DE_COLUMNA`; el NOMBRE de la columna es lo que queda al leer sus palabras en orden
 * de lectura (arriba-abajo, izquierda-derecha) y normalizar. Un encabezado de tres renglones
 * —`FECHA DE` / `RECEPCIÓN DEL REPORTE` / etc.— da una sola columna por cada bloque vertical,
 * que es lo que el ojo ve y lo que el documento quiso decir.
 *
 * @param {Array<{texto:string, x:number, x2:number, y:number}>} palabras — las del ENCABEZADO
 * @returns {Array<{nombre:string, x:number, x2:number}>} de izquierda a derecha
 */
export function columnasDeEncabezado(palabras, { separacion = SEPARACION_DE_COLUMNA } = {}) {
  const ws = (palabras || [])
    .filter((w) => Number.isFinite(w?.x) && Number.isFinite(w?.x2))
    .slice()
    .sort((a, b) => a.x - b.x);
  const grupos = [];
  for (const w of ws) {
    const u = grupos[grupos.length - 1];
    if (u && w.x <= u.x2 + separacion) {
      u.x2 = Math.max(u.x2, w.x2);
      u.palabras.push(w);
    } else {
      grupos.push({ x: w.x, x2: w.x2, palabras: [w] });
    }
  }
  return grupos.map((g) => ({
    nombre: normalizarTexto(
      g.palabras.slice().sort((a, b) => (a.y - b.y) || (a.x - b.x)).map((w) => w.texto).join(" "),
    ),
    x: g.x,
    x2: g.x2,
  }));
}

/**
 * La columna que el encabezado llamó así. FAIL-CLOSED: si DOS columnas responden al mismo
 * nombre, no se elige ninguna — una etiqueta que responde por dos columnas lee el número de la
 * equivocada, en silencio, que es la misma clase de fallo que `alias-ambiguo-al-acortar`.
 */
export function columnaLlamada(columnas, re) {
  const hits = (columnas || []).filter((c) => re.test(c.nombre));
  return hits.length === 1 ? hits[0] : null;
}

/** ¿Este token cae bajo esta columna? Solape de intervalos con su holgura, nada más. */
export function caeEnLaColumna(col, w, holgura = HOLGURA_DE_COLUMNA) {
  return w.x2 > col.x - holgura && w.x < col.x2 + holgura;
}

/**
 * ¿Este renglón FUNDE dos columnas que ya estaban separadas? PURA.
 *
 * Agregar palabras a un encabezado sólo puede ENGORDAR sus columnas o estrenar otras: las
 * palabras viejas siguen ahí, así que cada columna vieja queda contenida en exactamente una
 * nueva. Que una nueva contenga DOS viejas es entonces la firma EXACTA de una fusión — y hay que
 * mirar la contención, no el conteo: un renglón que funde dos columnas y estrena una tercera
 * deja el total igual y habría pasado inadvertido.
 */
function fundeColumnas(antes, despues) {
  return despues.some((d) => antes.filter((a) => a.x >= d.x && a.x2 <= d.x2).length > 1);
}

/**
 * EL ENCABEZADO DE LA TABLA: los renglones de arriba de la fila de datos que declaran SUS
 * columnas, y ni uno más. PURA.
 *
 * Se sube renglón a renglón desde la fila de datos y se para ante el primero que FUNDA dos
 * columnas ya declaradas. No es un recorte ni una medida: es lo que un encabezado ES. Un
 * encabezado SEPARA columnas —ése es todo su trabajo—, mientras que el mobiliario del papel (la
 * cabecera con el número de cuenta y el folio de página, el pie con las notas) las CRUZA, porque
 * es texto que no pertenece a ninguna. La distinción la entrega el documento en su propia
 * tipografía, así que acá no se escribe ni un punto: una banda de N pt sería la medición de hoy
 * disfrazada de regla, el mismo canje que `fuera-del-detalle.mjs` se prohíbe para la columna
 * MONTO y que `columnasDeEncabezado` se prohíbe para las `x`.
 *
 * PARAR ES LA DIRECCIÓN SEGURA: lo ya acumulado son las columnas FINAS, y pararse de más cuesta
 * un renglón de encabezado. No pararse cuesta un mapa que lee el número de la columna
 * equivocada sin que nadie se entere, que es el fallo que este módulo entero existe para evitar.
 *
 * EXPORTADA para que el SONDEO (`lib/sondeo-credito.mjs`) lea el encabezado del detalle con la
 * MISMA definición que usa el cajón de §D1. Un instrumento que derivara sus columnas por su
 * cuenta mediría un encabezado que el lector no ve, y su respuesta no diría nada sobre por qué
 * el lector captura de menos. Exportarla no cambia ni una lectura: es la misma función.
 */
export function encabezadoDeLaTabla(filas, tope, idx) {
  const palabras = [];
  let columnas = [];
  for (let j = idx - 1; j >= tope; j--) {
    const candidatas = columnasDeEncabezado(palabras.concat(filas[j]));
    if (fundeColumnas(columnas, candidatas)) break;
    palabras.push(...filas[j]);
    columnas = candidatas;
  }
  return palabras;
}

/**
 * SPEC-F2§D1 — LA SECCIÓN A LA QUE PERTENECE UNA FILA, tal como el documento la declaró.
 *
 * SON DOS PREGUNTAS CON DOS ALCANCES DISTINTOS, y contestarlas con uno solo fue el defecto:
 *
 *   · ¿DE QUÉ TABLA ES ESTA FILA? → la contesta el TÍTULO, y se busca hacia atrás CRUZANDO
 *     PÁGINAS hasta el piso. Una sección no siempre cabe en una página: el banco imprime el
 *     título al pie de una y el renglón de datos al principio de la siguiente, y eso pasa en 2
 *     de los 3 meses reales que tienen sección (informe `finanzas-cajon-no-clasifica-en-real`).
 *     Buscándolo sólo dentro de la página del dato se devolvía `null`, o sea el instrumento
 *     diciendo "no se puede saber" sobre algo que el documento SÍ declara — una afirmación sobre
 *     el lector disfrazada de afirmación sobre el papel, la misma clase de motivo falso del
 *     recibo 0121.
 *
 *   · ¿CON QUÉ COLUMNAS SE LEE? → la contesta el ENCABEZADO, y ahí el alcance se ESTRECHA en vez
 *     de ensancharse. Es la mitad que carga el peso: cruzando el salto, "todo lo que hay entre el
 *     título y la fila" incluye el PIE de la página anterior y la CABECERA de la siguiente, y
 *     `columnasDeEncabezado` los funde con las columnas de verdad (medido sobre el documento
 *     real: las SEIS colapsan en TRES, y `MONTO` pasa de 25 pt a 58 pt porque el folio de página
 *     cae a menos de un hueco de columna a su derecha). Sobre el documento QUIETO ese mapa sucio
 *     devuelve el mismo número correcto — por eso no se nota, y por eso el falsador corre el
 *     documento en vez de mirarle la salida.
 *
 * El encabezado se lee SIEMPRE en la página de la fila de datos, y desde ahí hacia arriba: una
 * tabla encabeza donde imprime sus datos. Si el banco partiera el encabezado del lado de allá del
 * salto, acá no se encuentra y el renglón queda `no-establecida` NOMBRADA — la salida
 * fail-closed de siempre. No se busca del otro lado por la misma razón que no se inventa la
 * banda: no está medido que ocurra, y el arreglo especulativo es el que después nadie puede
 * falsar.
 *
 * `limite` es el pie que cerró el detalle: el PISO de la búsqueda del título, ahora en sus DOS
 * coordenadas. Sin él una fila de la sección de aclaraciones podría "encontrar" un título que
 * vive antes del pie, o sea de otra tabla. `null` ⇒ no se cruza ninguna página: sin pie declarado
 * no hay suelo, y buscar hacia atrás sin suelo es exactamente lo que el piso evita.
 *
 * @param {Array<{numero:number, palabras:Array<object>}>} paginas — el documento entero
 * @param {number} pagina — `numero` de la página donde está la fila de datos
 * @param {number} idx — índice de la fila de datos dentro de su página
 * @param {{pagina:number, fila:number}|null} limite — el pie del detalle
 * @returns {{titulo:string, columnas:Array<{nombre,x,x2}>}|null}
 */
export function seccionDeLaFila(paginas, pagina, idx, limite = null) {
  const filasDe = (n) => {
    const pg = (paginas || []).find((p) => p.numero === n);
    return pg ? agruparFilas(pg.palabras) : [];
  };
  const enLaPagina = filasDe(pagina);
  const hasta = limite ? limite.pagina : pagina;
  for (let p = pagina; p >= hasta; p--) {
    const filas = p === pagina ? enLaPagina : filasDe(p);
    const piso = limite && p === limite.pagina ? limite.fila : 0;
    for (let j = (p === pagina ? idx : filas.length) - 1; j >= piso; j--) {
      const titulo = normalizarTexto(filas[j].map((w) => w.texto).join(" "));
      if (!SECCIONES_CLASIFICABLES.some((s) => s.titulo.test(titulo))) continue;
      // El TECHO del encabezado: el título cuando comparte página con el dato, y el borde de la
      // página cuando el título quedó del otro lado del salto.
      const tope = p === pagina ? j + 1 : 0;
      return { titulo, columnas: columnasDeEncabezado(encabezadoDeLaTabla(enLaPagina, tope, idx)) };
    }
  }
  return null;
}

// ── DÓNDE ESTÁ LA TABLA, INFERIDO DE LA PÁGINA (SPEC-F2§B11 · análisis de maquetación) ───────
//
// EL DEFECTO QUE CIERRA. Hasta hoy `santander-crédito` decidía dónde empieza y dónde acaba su
// tabla de una sola manera: BUSCANDO UN LITERAL QUE YA TENÍA ESCRITO. El pie, por
// `REDACCIONES_DE_PIE` (cuatro cadenas, ancladas con `^` contra el renglón ENTERO). El
// encabezado, por tres palabras (`fecha`+`descripcion`+`importe`) exigidas en UN MISMO renglón
// visual. Las dos son la misma apuesta: llegar con la forma ya decidida y preguntarle al
// documento si la cumple.
//
// Esa apuesta no falla poco: FALLA A CERO. Medido sobre nueve estados reales de `likeu`
// (2026-09-16, con `ops/dev/sondeo.sh`): encabezado no hallado en **9 de 9** —cero, y cero con
// columna IMPORTE— y pie no hallado en **8 de 9**. No es que el lector lea mal las filas: es que
// no consigue LOCALIZAR LA TABLA, y entonces el alcance queda ABIERTO, la sección A MESES se
// cuela en el cuadre y `cargos` no puede cerrar por más bien que se lean los renglones.
//
// Es la firma que el análisis de maquetación ya tiene nombrada: los métodos de ARRIBA-ABAJO
// (imponer la forma esperada, decidir con umbrales globales) fallan a cero; los de ABAJO-ARRIBA
// (agrupar lo que la página TIENE y estimar la estructura desde ahí) fallan parcialmente. Esto
// es el carril de abajo-arriba, y no reemplaza al literal: lo RESPALDA donde el literal calla.
//
// QUÉ INFIERE, Y DE QUÉ. Una tabla de estado de cuenta es, antes que nada, una columna de
// importes ALINEADOS por su borde derecho con varias filas colgando de ella. Eso no se supone:
// se MIDE en la página, en cada corrida.
//   1. los EJES de alineación de los importes, agrupando sus `x2`;
//   2. la COLUMNA de la tabla = el eje con más soporte (cuántos RENGLONES cuelgan de él);
//   3. las BANDAS = los tramos contiguos de renglones que cuelgan de esa columna;
//   4. dentro de una banda, los renglones de DATOS (los que traen fecha) y los de RESUMEN (los
//      que no). Los de resumen que CIERRAN la banda son el PIE — sin saber qué palabra usa el
//      banco, que es justo lo que permite hallar un pie cuya redacción no está en ninguna lista;
//   5. el ENCABEZADO = el bloque de arriba del primer dato que DECLARA columnas bajo las cuales
//      caen las palabras de esos datos, y se CORROBORA contra ellos.
//
// NI UNA COORDENADA, Y ES EL PUNTO ENTERO. Las constantes de abajo son CONTEOS (cuántos
// renglones hacen una columna, cuánto hueco tolera una banda) y HOLGURAS TIPOGRÁFICAS. Ninguna
// es una posición: una `x` escrita sería la medición de hoy disfrazada de regla, el canje que
// `columnasDeEncabezado`, `fuera-del-detalle.mjs` y `montoDelDesgloseHSBC` se prohíben.
//
// LA ÚNICA FORMA QUE SE SUPONE, DECLARADA: que un renglón de DATOS trae una FECHA. No es un
// umbral global ni una expectativa sobre la página — es una propiedad del renglón, evaluada
// renglón por renglón, y es la misma que §B11 declara como lo único que separa un movimiento de
// una leyenda con un importe al lado. Sin ella la PORTADA —que también alinea importes— se
// leería como una tabla y su «pie» cortaría el detalle antes de que empiece. Hay test.
//
// ESTO NO ES UN JUEZ. No lee un total, no arma una aserción y no toca `verificarContraTotales`.
// Contesta ¿DÓNDE? —la pregunta del ALCANCE— y jamás ¿QUÉ DICE?, que sigue siendo del
// localizador con sus anclas literales. Esa distinción ya está escrita en
// `limiteDetalleSantanderCredito`, y es lo que impide que inferir una estructura pueda aflojar
// un centavo del cuadre.

/**
 * Cómo llama el banco a la columna del importe de un movimiento. UNA sola definición: el sondeo
 * (`lib/sondeo-credito.mjs`) la importa de acá en vez de escribirla otra vez — dos nombres del
 * mismo hecho se separan, y el que se queda atrás pregunta por una columna que nadie declara.
 */
export const NOMBRE_COLUMNA_IMPORTE = /\bimporte\b/;

/** Cuántos RENGLONES hacen una columna. CONTEO, no posición (cf. `columnaDeMarcadorHSBC`). */
export const MIN_RENGLONES_DE_COLUMNA = 3;

/** Holgura del borde derecho de un importe contra el eje de su columna (pt). No es una posición. */
export const HOLGURA_DE_EJE = HOLGURA_DE_COLUMNA;

/**
 * Cuántos renglones SIN importe tolera una banda sin partirse. CONTEO: una tabla seccionada
 * reimprime su rótulo de plástico y su encabezado en medio, y eso son dos o tres renglones. Con
 * 0 la tabla se parte en cada sección; con un número grande dos tablas distintas se funden y el
 * pie de la primera deja de cerrar nada.
 */
export const MAX_HUECO_DE_BANDA = 3;

/**
 * Cuántas columnas tiene que explicar un encabezado para aceptarse como el de esta tabla. DOS:
 * la de importes no cuenta sola — cualquier renglón de arriba la «explica» por estar arriba.
 */
export const MIN_COLUMNAS_CORROBORADAS = 2;

/** Por qué una página no entregó estructura. CIEGO NUNCA se devuelve como un cero. */
export const SIN_ESTRUCTURA = Object.freeze({
  SIN_IMPORTES: "sin-importes-en-la-pagina",
  EJE_SIN_SOPORTE: "eje-de-importes-sin-soporte",
  SIN_FILAS_DE_DATOS: "banda-sin-filas-de-datos",
  EJE_AMBIGUO: "eje-de-importes-ambiguo",
});

/** Por qué una tabla hallada no entrega una de sus partes. */
export const SIN_PARTE = Object.freeze({
  ENCABEZADO_NO_CORROBORA: "encabezado-no-corrobora-los-datos",
  ENCABEZADO_AUSENTE: "encabezado-ausente-sobre-la-banda",
  PIE_INTERRUMPE_LA_TABLA: "resumen-interrumpe-la-tabla-no-la-cierra",
  TABLA_SIN_DATOS_SUFICIENTES: "tabla-con-muy-pocas-filas-de-datos",
});

/** ¿Trae este renglón una fecha explícita? La ÚNICA forma que se supone (ver el bloque de arriba). */
function filaConFecha(fila) {
  return fila.some((w) => parseFechaBBVA(w.texto) != null);
}

/**
 * LOS EJES DE ALINEACIÓN DERECHA de los importes de una página, con su SOPORTE.
 *
 * El soporte es cuántos RENGLONES DISTINTOS cuelgan del eje, no cuántos importes: un renglón con
 * tres importes en la misma columna es UN renglón, y contar tokens haría que una sola fila rara
 * pareciera una tabla.
 *
 * DOS PROPIEDADES DECLARADAS, para que nadie las descubra de nuevo:
 *   · el agrupado es ENCADENADO (cada `x2` se compara con el del grupo que viene creciendo), y eso
 *     absorbe la jitter del OCR —que es para lo que sirve— a cambio de que una escalera de
 *     importes a menos de una holgura de distancia pueda fundirse en un eje ancho. **No se le pone
 *     un tope de ancho** porque sería una constante escrita sin medición; y el daño está acotado
 *     por construcción: la pertenencia a un eje se pregunta por su BORDE DERECHO
 *     (`importesEnLaColumna`), así que un eje ancho no admite de más, y quien juzga sigue siendo
 *     el CUADRE.
 *   · el desempate de soporte es el eje MÁS A LA DERECHA. Un estado alinea sus importes al margen
 *     derecho; ante dos columnas igual de pobladas, la de la derecha es la del dinero.
 *
 * @returns {Array<{x:number, x2:number, soporte:number, filas:Array<number>}>} por soporte desc
 */
export function ejesDeImporte(filas, { holgura = HOLGURA_DE_EJE } = {}) {
  const puntos = [];
  (filas || []).forEach((fila, i) => {
    for (const w of fila) {
      if (formaToken(w.texto) === "IMPORTE") puntos.push({ i, x: w.x, x2: w.x2 });
    }
  });
  puntos.sort((a, b) => a.x2 - b.x2);
  const grupos = [];
  for (const p of puntos) {
    const u = grupos[grupos.length - 1];
    if (u && p.x2 - u.x2 <= holgura) {
      u.x = Math.min(u.x, p.x);
      u.x2 = Math.max(u.x2, p.x2);
      u.filas.add(p.i);
    } else {
      grupos.push({ x: p.x, x2: p.x2, filas: new Set([p.i]) });
    }
  }
  return grupos
    .map((g) => ({ x: g.x, x2: g.x2, soporte: g.filas.size, filas: [...g.filas].sort((a, b) => a - b) }))
    .sort((a, b) => b.soporte - a.soporte || b.x2 - a.x2);
}

/**
 * LAS TABLAS QUE CUELGAN DE UNA COLUMNA, Y EL PIE DE CADA UNA.
 *
 * Se recorren en orden los renglones que cuelgan del eje y se parten en rachas: los que traen
 * FECHA son DATOS, los que no son RESUMEN. Una TABLA es una racha de datos; su PIE es la racha
 * de resúmenes que viene INMEDIATAMENTE después.
 *
 * ── POR QUÉ NO ALCANZA CON «LOS RESÚMENES DEL FINAL» ────────────────────────────────────────
 * Porque la sección A MESES viene DESPUÉS del pie y alinea sus importes en la MISMA columna: el
 * pie del detalle no queda al final de nada, queda EN MEDIO. Buscarlo en la cola devuelve `null`
 * justo en el documento que este encargo existe para arreglar — medido sobre la fixture limpia
 * antes de escribir esto. Lo que define un pie no es estar último: es venir DESPUÉS DE DATOS y
 * cortarlos.
 *
 * ── Y POR QUÉ SE EXIGE QUE VENGA DESPUÉS DE DATOS ──────────────────────────────────────────
 * Porque un renglón de resumen que los PRECEDE es otra cosa (un `SALDO ANTERIOR` que abre la
 * sección), y tomarlo por pie cortaría el detalle antes de que empiece — el mismo fallo que
 * `limiteDetalleSantanderCredito` se prohíbe al no anclar en `/^total/`.
 *
 * `maxHueco` es cuántos renglones SIN importe se toleran entre la última fila de datos y su pie
 * (y entre dos filas de datos de la misma tabla): un CONTEO, porque ahí el banco reimprime su
 * rótulo de plástico y su encabezado. Más lejos que eso ya es otra tabla.
 */
export function tablasDelEje(filas, filasDelEje, { maxHueco = MAX_HUECO_DE_BANDA } = {}) {
  const rachas = [];
  for (const i of filasDelEje || []) {
    const clase = filaConFecha(filas[i]) ? "dato" : "resumen";
    const u = rachas[rachas.length - 1];
    if (u && u.clase === clase && i - u.hasta - 1 <= maxHueco) u.hasta = i;
    else rachas.push({ clase, desde: i, hasta: i, filas: [] });
    rachas[rachas.length - 1].filas.push(i);
  }
  const out = [];
  for (let k = 0; k < rachas.length; k++) {
    if (rachas[k].clase !== "dato") continue;
    const datos = rachas[k];
    const sig = rachas[k + 1];
    // CANDIDATO, no pie: quién decide es `estructuraDePagina`, que tiene los encabezados
    // delante. Un renglón de resumen que INTERRUMPE la tabla (un interés, una comisión, o una
    // fila cuya fecha el OCR no supo leer) tiene exactamente esta forma, y tomarlo por pie
    // TIRA MOVIMIENTOS BUENOS. Ver `pieCierraLaTabla`.
    const pieCandidato = sig && sig.clase === "resumen" && sig.desde - datos.hasta - 1 <= maxHueco
      ? { desde: sig.desde, hasta: sig.hasta, renglones: sig.filas.length }
      : null;
    const proxima = rachas.slice(k + 1).find((r) => r.clase === "dato");
    out.push({
      desde: datos.desde,
      hasta: datos.hasta,
      datos: datos.filas,
      pieCandidato,
      siguienteDato: proxima ? proxima.desde : null,
    });
  }
  return out;
}

/**
 * ¿ESE RENGLÓN DE RESUMEN CIERRA LA TABLA, O LA INTERRUMPE? PURA.
 *
 * EL DEFECTO QUE CIERRA, medido antes de escribirla: un renglón que cuelga de la columna y no
 * trae fecha —un `INTERES ORDINARIO`, una comisión, o una fila de movimiento cuya FECHA EL OCR NO
 * SUPO LEER— tiene la misma forma que un pie. Tomándolo por pie, el alcance corta ahí y **los
 * movimientos de abajo salen del cuadre**: 2 de 5 en el caso medido. Eso no es «quitar filas de
 * más», es tirar filas BUENAS, y el síntoma río abajo es un descuadre que parece daño de lectura
 * — el diagnóstico falso que los recibos 0121/0130/0146 existen para no repetir.
 *
 * QUIÉN LOS SEPARA ES EL DOCUMENTO, no un umbral: **las filas de UNA tabla son CONTIGUAS sobre su
 * eje.** Así que el candidato es pie si:
 *   · no hay más datos debajo (cierra la página), o
 *   · entre el candidato y los datos de abajo el documento IMPRIMIÓ ALGO que no cuelga del eje —
 *     el título de la sección siguiente y su encabezado, que es justo lo que §D1 llama otra tabla.
 * Un interés en medio del detalle no cumple ninguna: los datos siguen en el renglón de al lado,
 * sin nada impreso en medio.
 *
 * SE MIRA EL HUECO, NO EL ENCABEZADO, y la diferencia está MEDIDA: la primera versión exigía que
 * la tabla de abajo tuviera un encabezado CORROBORADO, y por el camino real (fixture → PDF → OCR
 * del texto) ese encabezado a veces no corrobora — el pie se perdía y el mes volvía a salir
 * `descuadre-contra-totales`. Lo cazó el falsador, no la revisión: los tests en memoria pasaban.
 * Un hueco es un hecho de la MAQUETACIÓN y sobrevive al viaje; una corroboración de columnas, no.
 *
 * `> 0` no es un umbral calibrado: es «¿hay algo impreso en medio?». Con `0` los renglones son
 * vecinos y pertenecen a la misma tabla.
 */
export function pieCierraLaTabla(tabla) {
  if (!tabla.pieCandidato) return false;
  if (tabla.siguienteDato == null) return true;
  return tabla.siguienteDato - tabla.pieCandidato.hasta - 1 > 0;
}

/**
 * EL ENCABEZADO DE UNA BANDA, Y SU CORROBORACIÓN CONTRA LOS DATOS QUE ENCABEZA.
 *
 * Se sube desde la primera fila de datos con `encabezadoDeLaTabla` —la MISMA función con la que
 * §D1 arma el suyo, que se para ante el primer renglón que FUNDE dos columnas ya declaradas— y
 * después se le PIDEN CUENTAS: ¿cuántas de sus columnas tienen, debajo, palabras de al menos
 * `MIN_RENGLONES_DE_COLUMNA` filas de datos? Un encabezado que no explica las filas de abajo no
 * es el encabezado de esta tabla, y se RECHAZA NOMBRADO en vez de devolverse igual.
 *
 * Ése es el paso que convierte «el renglón de arriba» en una ESTIMACIÓN COMPROBADA: la forma no
 * se impone, se propone y se verifica contra lo que la página tiene.
 */
export function encabezadoDeLaBanda(filas, tabla, opts = {}) {
  const minRen = opts.minRenglones ?? MIN_RENGLONES_DE_COLUMNA;
  const minCols = opts.minColumnas ?? MIN_COLUMNAS_CORROBORADAS;
  const datos = tabla.datos || [];
  const primero = datos[0];
  if (primero == null || primero === 0) return { motivo: SIN_PARTE.ENCABEZADO_AUSENTE };
  const palabras = encabezadoDeLaTabla(filas, 0, primero);
  if (!palabras.length) return { motivo: SIN_PARTE.ENCABEZADO_AUSENTE };
  const columnas = columnasDeEncabezado(palabras);
  const exigidas = Math.min(minRen, datos.length);
  const corroboradas = columnas.filter((c) => {
    const n = datos.filter((i) => filas[i].some((w) => w.x2 > c.x && w.x < c.x2)).length;
    return n >= exigidas;
  }).length;
  if (corroboradas < minCols) return { motivo: SIN_PARTE.ENCABEZADO_NO_CORROBORA, columnas, corroboradas };
  // El renglón que se devuelve es el de ARRIBA del bloque: ahí empieza el encabezado.
  const ys = palabras.map((w) => w.y).filter((y) => Number.isFinite(y));
  const yTope = ys.length ? Math.min(...ys) : null;
  let fila = primero - 1;
  if (yTope != null) {
    for (let j = primero - 1; j >= 0; j--) {
      if (filas[j].some((w) => w.y === yTope)) { fila = j; break; }
    }
  }
  return { fila, columnas, corroboradas };
}

/**
 * LA ESTRUCTURA DE UNA PÁGINA: su columna de importes, sus bandas, y de cada banda su encabezado
 * y su pie. PURA.
 */
export function estructuraDePagina(pagina, opts = {}) {
  const minRenglones = opts.minRenglones ?? MIN_RENGLONES_DE_COLUMNA;
  const filas = agruparFilas(pagina.palabras || []);
  const ejes = ejesDeImporte(filas, opts);
  if (!ejes.length) return { ok: false, pagina: pagina.numero, motivo: SIN_ESTRUCTURA.SIN_IMPORTES };
  const eje = ejes[0];
  if (eje.soporte < minRenglones) {
    return { ok: false, pagina: pagina.numero, motivo: SIN_ESTRUCTURA.EJE_SIN_SOPORTE, soporte: eje.soporte };
  }
  // EL EMPATE NO SE DESEMPATA EN SILENCIO. Cuando dos ejes tienen el MISMO soporte —el caso de un
  // detalle que imprime dos importes por fila en dos columnas, que es justo lo que motiva este
  // trabajo— quedarse con el de más a la derecha REPRODUCE `tokens[tokens.length - 1]`, la regla
  // vieja, pero con cara de derivada del documento. Se NIEGA con motivo, como `columnaLlamada` y
  // `aliasDeInstituciones`: sin columna la lectura cae a la regla de siempre, que es lo que hacía
  // ayer, y el sondeo puede CONTAR cuántas páginas quedan así.
  if (ejes.length > 1 && ejes[1].soporte === eje.soporte) {
    return { ok: false, pagina: pagina.numero, motivo: SIN_ESTRUCTURA.EJE_AMBIGUO, soporte: eje.soporte };
  }
  const crudas = tablasDelEje(filas, eje.filas, opts);
  if (!crudas.length) {
    return { ok: false, pagina: pagina.numero, motivo: SIN_ESTRUCTURA.SIN_FILAS_DE_DATOS, soporte: eje.soporte };
  }
  const tablas = crudas.map((t) => {
    const enc = encabezadoDeLaBanda(filas, t, opts);
    const cierra = pieCierraLaTabla(t);
    return {
      desde: t.desde,
      hasta: t.hasta,
      datos: t.datos.length,
      encabezado: enc.motivo ? null : enc,
      encabezado_motivo: enc.motivo || null,
      pie: cierra ? t.pieCandidato : null,
      pie_motivo: !t.pieCandidato ? null : (cierra ? null : SIN_PARTE.PIE_INTERRUMPE_LA_TABLA),
    };
  });
  return { ok: true, pagina: pagina.numero, columna: { x: eje.x, x2: eje.x2, soporte: eje.soporte }, ejes: ejes.length, tablas };
}

/**
 * LA ESTRUCTURA DEL DOCUMENTO: una entrada por página, más las dos posiciones que el alcance
 * necesita —el PRIMER pie y el PRIMER encabezado— en las MISMAS coordenadas `{pagina, fila}` con
 * las que ya viajan `limiteDeDetalle` e `inicioDeDetalle`. Lo que se compara tiene que ser
 * comparable con lo que ya existe.
 *
 * SE TOMA EL PRIMERO, igual que `limiteDetalleSantanderCredito`, y el LÍMITE de eso está
 * DECLARADO: un estado que imprima un SUBTOTAL por plástico y su pie recién al final cortaría en
 * el subtotal, y el detalle saldría CORTO. No se disimula porque **falla RUIDOSO**: menos filas en
 * la Σ ⇒ el CUADRE no cierra ⇒ el mes no entra, con su motivo. Y sólo puede ocurrir donde el banco
 * NO imprime ninguna de las redacciones que conoce el alcance, porque si las imprime gana el
 * literal. Preferir el ÚLTIMO pie sería la otra mitad del canje —sobre-capturar en silencio— y
 * ésa es la dirección que este repo no elige. Si la medición dice que ocurre, se arregla
 * emparejando cada pie con el encabezado que abre SU sección, que es otro acto.
 */
export function estructuraDelDocumento(paginas, opts = {}) {
  const minRenglones = opts.minRenglones ?? MIN_RENGLONES_DE_COLUMNA;
  const porPagina = (paginas || []).map((pg) => estructuraDePagina(pg, opts));
  let pie = null, encabezado = null;
  for (const e of porPagina) {
    if (!e.ok) continue;
    for (const t of e.tablas) {
      if (!encabezado && t.encabezado) encabezado = { pagina: e.pagina, fila: t.encabezado.fila };
      // EL PIE SÓLO SE TOMA DE UNA TABLA QUE SEA UNA TABLA, y el mínimo es el MISMO conteo que
      // separa una columna de una coincidencia. EL DEFECTO QUE CIERRA, medido: la PORTADA imprime
      // renglones fechados —`PAGO MÍNIMO AL 05-FEB-2026 … 4,000.00`— colgados de su columna de
      // importes. UNO solo basta para formar una «tabla» de una fila cuyo vecino de abajo
      // (`LÍMITE DE CRÉDITO …`) pasa por pie: el alcance cortaba en la PÁGINA 1 y el estado
      // ENTERO salía `sin-movimientos-reconocidos`. El guard de `banda-sin-filas-de-datos` no lo
      // atajaba — la portada SÍ tenía una fila con fecha.
      if (!pie && t.pie && t.datos >= minRenglones) pie = { pagina: e.pagina, fila: t.pie.desde };
    }
    if (pie && encabezado) break;
  }
  // `ok: true` significa QUE SE MIRÓ, no que se haya hallado algo: `pie`/`encabezado` en `null`
  // son una MEDICIÓN («se miró y esta página no declara una tabla»), y cada página lleva su
  // propio motivo. Es la distinción `ciego`/`vacia` de `cobertura-declarada.mjs`, otra vez.
  // Por eso este hook NO es fail-closed como el de `santander-débito`: allá la calibración
  // decide el SIGNO y sin ella el estado entero entra al revés; acá decide un refuerzo, y
  // rechazar el documento porque la inferencia no halló nada rompería lo que hoy funciona.
  return { ok: true, paginas: porPagina, pie, encabezado };
}

// ── DÓNDE ESTÁ LA TABLA, LEÍDO DE LAS RAYAS QUE EL DOCUMENTO DIBUJA (SPEC-F2§B11-GEO) ────────
//
// LA TERCERA FUENTE DEL ALCANCE, y la única que no pasa por el OCR.
//
// El bloque de arriba (§B11-EST, recibo 0148) infiere la tabla de la ALINEACIÓN DE LOS IMPORTES,
// y está medido que casi no habla en este emisor: **la estructura halló una tabla en 1 de 9
// estados de `likeu`, y el pie sólo por estructura en 0 de 9**. No es un fallo suyo: se apoya en
// tokens que salieron del OCR, y en este perfil los importes son justamente lo que no se lee
// bien. Se le estaba pidiendo a la parte dañada del documento que explicara su propia estructura.
//
// Las RAYAS no tienen ese problema. Viven en la capa vectorial (`lib/pdf-rayas.mjs`) y se leen
// exactas del archivo: si el banco dibujó la tabla, dijo dónde empieza y dónde acaba con
// precisión de impresión, y ninguna lectura puede dañar ese dato. Medido por firstmate el
// 2026-09-16 sobre seis estados reales de las tres tarjetas: de 6 900 a 10 800 líneas por
// documento, cinco a siete veces la geometría de hsbc, consistente en los seis.
//
// ── EL ORDEN ES LA DECISIÓN, Y ES EL MISMO QUE EL DE 0148 ───────────────────────────────────
// La REDACCIÓN del banco gana. Después la ESTRUCTURA del texto, que está MEDIDA como no-inventora
// (cero discrepancias contra el literal donde las dos hablan). La GEOMETRÍA va TERCERA, y ocupa
// sólo el hueco que las otras dos dejan vacío — hoy, 8 de 9 estados de `likeu`. De ahí sale la
// propiedad que hace que esto no pueda romper nada: **un límite sólo puede QUITAR filas de una Σ
// que hoy está ABIERTA, nunca agregarlas**. Y donde el corte cayera mal, falla RUIDOSO: menos
// filas ⇒ el CUADRE no cierra ⇒ el mes no entra, con su motivo. Nunca en silencio.
//
// ESTO NO TOCA NINGÚN JUEZ. Ni `verificarContraTotales`, ni `tolerancia_centavos`, ni §B10, ni la
// silueta, ni la composición. Cambia DÓNDE EMPIEZA Y ACABA lo que se suma, que es lo único que
// §B11-GEO autoriza.

/**
 * Cuántas filas FECHADAS tiene que contener una rejilla para ser el DETALLE.
 *
 * Es el mismo conteo y el mismo motivo que el guard que 0148 le puso al pie inferido: la PORTADA
 * imprime renglones fechados dentro de recuadros (`PAGO MÍNIMO AL <fecha> … <importe>`), y una
 * caja con UNA fila fechada adentro pasaría por tabla del detalle — el alcance cortaría en la
 * página 1 y el estado entero saldría `sin-movimientos-reconocidos`.
 */
export const MIN_FECHADAS_EN_REJILLA = MIN_RENGLONES_DE_REJILLA;

/** ¿Cae esta fila visual DENTRO de la caja de la rejilla? */
export function filaEnRejilla(fila, rej) {
  if (!fila.length) return false;
  const y = Math.min(...fila.map((w) => w.y));
  const y2 = Math.max(...fila.map((w) => w.y2 ?? w.y));
  return y >= rej.y - TOL_ALINEACION && y2 <= rej.y2 + TOL_ALINEACION
    && fila.some((w) => w.x >= rej.x - TOL_ALINEACION && w.x2 <= rej.x2 + TOL_ALINEACION);
}

/**
 * LAS REJILLAS DEL DOCUMENTO, en orden, con cuántas filas FECHADAS encierra cada una.
 *
 * Una página sin `rayas` no es una página sin rejilla: es una página que no se miró (el camino de
 * la capa de texto no las trae, y quien las adjunta es `extraerPaginas` cuando el perfil lo pide).
 * Por eso `mirada` viaja aparte de `rejillas`, y quien pregunta puede distinguir «no dibuja» de
 * «no se miró». Ciego no es verde, una vez más.
 */
export function rejillasDelDocumento(paginas) {
  const out = [];
  let miradas = 0;
  for (const pg of paginas || []) {
    if (!Array.isArray(pg.rayas)) continue;
    miradas++;
    const filas = agruparFilas(pg.palabras || []);
    for (const rej of rejillasDePagina(pg.rayas)) {
      out.push({
        pagina: pg.numero,
        rejilla: rej,
        fechadas: filas.filter((f) => filaEnRejilla(f, rej) && filaConFecha(f)).length,
        filas,
      });
    }
  }
  return { miradas, rejillas: out };
}

/**
 * LA BANDA DEL DETALLE SEGÚN LA GEOMETRÍA, entera: qué rejillas la forman y dónde termina.
 *
 * La selección es UNA definición: la primera rejilla con ≥ `MIN_FECHADAS_EN_REJILLA` filas
 * fechadas más las que la continúan con la MISMA firma de columnas. Antes vivía inline en
 * `limiteGeometricoSantanderCredito`, que es quien la COMPONE ahora — el sondeo (recibo 0208,
 * Parte C) necesita la banda para contar dentro de ella, y una segunda copia del criterio se
 * separaría de la que corta el alcance: la que quedara atrás contaría fechas en una tabla que
 * el lector no lee.
 *
 * @returns {{miradas:number, rejillas:Array, limite:{pagina:number,fila:number}|null}}
 *   `rejillas: []` ⇒ no se pudo acotar el detalle por geometría (no hay rejilla con suficientes
 *   fechadas, o no se miró la capa). `limite` conserva las dos negativas de siempre.
 */
export function detalleGeometricoSantanderCredito(paginas) {
  const { miradas, rejillas } = rejillasDelDocumento(paginas);
  const i0 = rejillas.findIndex((r) => r.fechadas >= MIN_FECHADAS_EN_REJILLA);
  if (i0 < 0) return { miradas, rejillas: [], limite: null };
  let fin = i0;
  while (fin + 1 < rejillas.length && mismaFirmaDeColumnas(rejillas[fin].rejilla, rejillas[fin + 1].rejilla)) fin++;
  const ultima = rejillas[fin];
  const corte = ultima.rejilla.y2;
  const idx = ultima.filas.findIndex((f) => Math.min(...f.map((w) => w.y)) > corte + TOL_ALINEACION);
  return {
    miradas,
    rejillas: rejillas.slice(i0, fin + 1),
    limite: idx < 0 ? null : { pagina: ultima.pagina, fila: idx },
  };
}

/**
 * SPEC-F2§B11-GEO — ¿dónde termina el detalle, según la tabla que el documento DIBUJA?
 *
 * El detalle es la PRIMERA rejilla que encierra al menos `MIN_FECHADAS_EN_REJILLA` filas fechadas,
 * más las que la CONTINÚAN: las que vienen inmediatamente después con la MISMA firma de columnas.
 * Una tabla que sigue en la página siguiente reimprime sus columnas en las mismas `x`; la sección
 * A MESES las pone en otras (trae FOLIO). Esa comparación es exacta porque las `x` salen de la
 * capa vectorial y no del OCR — no hay jitter de lectura que perdonar.
 *
 * ── DOS NEGATIVAS QUE PARECEN DE MÁS Y SON LAS QUE LO VUELVEN SEGURO ────────────────────────
 *   · SI NADA SE IMPRIMIÓ DEBAJO DE LA ÚLTIMA REJILLA DE LA CORRIDA, SE DEVUELVE `null`. Desde esa
 *     página sola, «la tabla se acabó acá» y «la tabla sigue en la página siguiente» son
 *     indistinguibles, y cortar ahí borraría las páginas que faltan. El límite tiene que caer en
 *     un renglón REAL, impreso debajo de la tabla y en su misma página.
 *   · SI NINGUNA PÁGINA TRAE RAYAS, SE DEVUELVE `null` y no pasa nada: es el caso del camino de la
 *     capa de texto y de cualquier perfil que no pida geometría. El comportamiento queda idéntico
 *     al de antes de este carril, que es la condición de que se pueda soltar sin medir el resto.
 *
 * @returns {{pagina:number, fila:number}|null} la primera fila FUERA de alcance.
 */
export function limiteGeometricoSantanderCredito(paginas) {
  return detalleGeometricoSantanderCredito(paginas).limite;
}

/**
 * El límite geométrico, MEMOIZADO por el arreglo de páginas — misma razón y mismo recurso que
 * `estructuraInferida` y `alcanceHSBC`: `extraerMovimientos` consulta el alcance una vez por fila.
 */
const memoGeometria = new WeakMap();
export function limiteGeometricoInferido(paginas) {
  if (!memoGeometria.has(paginas)) memoGeometria.set(paginas, limiteGeometricoSantanderCredito(paginas));
  return memoGeometria.get(paginas);
}

/**
 * La estructura inferida de un documento, MEMOIZADA por el arreglo de páginas — misma razón y
 * mismo recurso que `alcanceHSBC`: `extraerMovimientos` la consulta una vez por fila capturada,
 * y varios recorridos del mismo documento podrían dar respuestas distintas el día que la
 * derivación deje de ser determinista.
 */
const memoEstructura = new WeakMap();
export function estructuraInferida(paginas) {
  if (!memoEstructura.has(paginas)) memoEstructura.set(paginas, estructuraDelDocumento(paginas));
  return memoEstructura.get(paginas);
}

/**
 * LA COLUMNA DE IMPORTES QUE GOBIERNA UNA FILA, y con qué AUTORIDAD.
 *
 *   · `declarada` — el encabezado de esa tabla llamó `importe` a esa columna. Es la palabra del
 *     banco, y manda: §D1 y §H1 ya lo tienen escrito («el nombre es la autoridad»).
 *   · `inferida` — la columna salió de la ALINEACIÓN y nadie la nombró. Evidencia más débil, y
 *     por eso puede DESEMPATAR entre varios importes de una fila pero NUNCA vetar el único que
 *     hay. Una inferencia que veta borra renglones que hoy entran, sin que nadie lo pida.
 *
 * `null` ⇒ esta fila no cuelga de ninguna tabla inferida: quien pregunte se queda con su regla
 * de siempre, que es lo que mantiene idéntico todo lo que hoy funciona.
 */
export function columnaDeLaFila(estructura, pagina, fila) {
  const pg = estructura?.paginas?.find((p) => p.ok && p.pagina === pagina);
  if (!pg) return null;
  const t = pg.tablas.find((x) => fila >= x.desde && fila <= x.hasta);
  if (!t) return null;
  const nombrada = t.encabezado ? columnaLlamada(t.encabezado.columnas, NOMBRE_COLUMNA_IMPORTE) : null;
  if (nombrada) return { col: nombrada, autoridad: "declarada" };
  return { col: pg.columna, autoridad: "inferida" };
}

/**
 * LOS IMPORTES DE UNA FILA QUE CAEN BAJO ESA COLUMNA — y las dos pertenencias NO son la misma
 * pregunta, a propósito:
 *
 *   · una columna DECLARADA es el TRAMO que ocupa su rótulo, y se pregunta por SOLAPE
 *     (`caeEnLaColumna`), que es lo que §D1 ya hace con `MONTO`;
 *   · una columna INFERIDA es un EJE de alineación derecha —es literalmente de dónde salió—, y
 *     se pregunta por su BORDE DERECHO. Preguntar por solape sobre un eje admitiría cualquier
 *     importe que empiece a su izquierda y termine lejos, que es justo el vecino del que hay que
 *     distinguirlo.
 */
export function importesEnLaColumna(palabras, c, holgura = HOLGURA_DE_EJE) {
  if (!c) return [];
  const dentro = c.autoridad === "declarada"
    ? (w) => caeEnLaColumna(c.col, w)
    : (w) => Math.abs(w.x2 - c.col.x2) <= holgura;
  return (palabras || []).filter((w) => formaToken(w.texto) === "IMPORTE" && dentro(w));
}

export const PERFILES = {
  generico: {
    id: "generico",
    signo: -1,
    minTokens: 3,
    corte: null, // día de corte del emisor; null ⇒ se pide por --corte o se cae a la regla cronológica
    etiquetasTotales: null,
    convencionSaldo: "deuda",
    esMovimiento(tokens) { return esMovimientoGenerico(tokens, this.minTokens); },
  },
  // SPEC-F2§B3 + §B3a — el resumen de Amex NO es same-row: es una TABLA horizontal (fila de
  // encabezados + fila de 5 valores). `formaTotales: "tabla"` activa el modo tabla-resumen de
  // extraerTotales; el mapeo columna→campo lo derivan las ETIQUETAS del encabezado alineadas por
  // posición horizontal, no el orden. Calibrado contra los 8 PDFs reales (leak-safe): las 5
  // columnas son saldo anterior · créditos/pagos · nuevos cargos · pago para no generar intereses
  // · pago mínimo. Identidad interna verificada 8/8: saldo_anterior − pagos + nuevos_cargos =
  // pago_no_intereses (= saldo al corte) — un swap de columnas la rompe.
  amex: {
    id: "amex",
    signo: -1,
    minTokens: 3,
    corte: 19, // día de corte del emisor; --corte lo pisa
    convencionSaldo: "deuda",
    // SPEC-finanzas§calendario-pagos (ENMIENDA 2026-10-06, D9) — QUÉ ES `saldo_cierre` en este
    // documento: la columna «pago para no generar intereses» (la tabla de abajo), o sea lo
    // REVOLVENTE, SIN el diferido a meses. Ver `CIERRES` en `tres-numeros.mjs`.
    cierreEs: "pngi",
    // SPEC-F2§B3d — tolerancia de REDONDEO para el cuadre de movimientos. Las conversiones FX
    // redondean al centavo por transacción; medido sobre los 8 reales, el descuadre residual real
    // salta a >500¢, así que 50¢ separa el redondeo del residuo sin enmascarar nada (3 meses dan
    // delta=0 exacto, uno da 2¢ de redondeo FX, los otros 4 dan >500¢ = residual explicable).
    tolerancia_centavos: 50,
    esMovimiento(tokens) { return esMovimientoGenerico(tokens, this.minTokens); },
    // SPEC-F2§B8 — activa el rescate de la fila-crédito sin día (amex-only; `generico` intacto).
    capturaCreditoSinDia: true,
    formaTotales: "tabla",
    tablaResumen: {
      // regex (sobre texto NORMALIZADO: sin acentos, minúsculas) que localiza la fila de encabezados
      header: /saldo anterior creditos cargos/,
      headerFilas: 2, // combina la fila que matchea + (headerFilas-1) filas de encabezado arriba
      minImportes: 4, // la fila de valores trae ≥ esto de importes
      tol: 40, // umbral de ALINEACIÓN horizontal etiqueta↔valor (bbox px). Load-bearing: §B3a lo sabotea.
      // orden = prioridad; `campo: null` ⇒ columna DESCARTADA con nombre (citada en el recibo).
      columnas: [
        { campo: "saldo_anterior", nombre: "saldo anterior", etiqueta: /saldo anterior/ },
        { campo: "pagos", nombre: "pagos y creditos", etiqueta: /credito/ },
        { campo: "cargos", nombre: "nuevos cargos", etiqueta: /nuevos cargos|(^| )cargos( |$)/ },
        { campo: "saldo_cierre", nombre: "pago para no generar intereses", etiqueta: /generar/ },
        { campo: null, nombre: "pago minimo", etiqueta: /minimo/ },
      ],
    },
    // el modo tabla compone los mismos campos que espera verificarContraTotales (cargos, pagos)
    // y persistirAsercionDeIngesta (saldo_anterior, saldo_cierre). etiquetasTotales queda por
    // compat de introspección; el modo tabla NO usa el camino same-row.
    etiquetasTotales: { saldo_anterior: /saldo anterior/, pagos: /credito/, cargos: /cargos/, saldo_cierre: /no generar/ },
    // SPEC-F2§B3b — TABLA DE COMPOSICIÓN de movimientos. Cada fila capturada se clasifica por su
    // ancla (primera regla que matchea; `ancla: null` = default). Firma: +1 crédito · −1 cargo.
    // Reglas PROBADAS contra el documento, no calibradas:
    //  · pago/credito → +1: la firma que satisface la ecuación de encadenamiento de F1, citando la
    //    columna "pagos y créditos" del resumen. Anclas CALIBRADAS contra los PDFs reales (jamás de
    //    memoria): `gracias por su pago` (amex principal) · `bonificacion` · y las DOS etiquetas de
    //    crédito de amex/Amex2 que el diagnóstico 0094 NO distinguió y que estaban cayendo a cargo:
    //    `pago recibido gracias` (el pago del tarjetahabiente adicional) y `credito por redencion mr`
    //    (recompensas MR aplicadas). NO `/pago/` suelto (matchearía `mercadopago*`, que es un CARGO),
    //    NI `/redencion/` suelto (matchearía `servicio de facturacion por redencion`, que es cargo/cero).
    //  · subtotal-capturado → excluir: no es transacción del detalle; se cuenta CON NOMBRE.
    //  · moneda-extranjera → −1, importe = ÚLTIMO (MXN): en la fila FX el importe en MN va a la
    //    derecha (última columna); el USD y el TC quedan a su izquierda. Probado: de 576 filas
    //    sólo 1 trae 2 importes, y el MXN es el último (parseImporte toma el último token).
    //  · cargo-financiero → −1: la identidad interna (recibo 0057) probó que `nuevos_cargos` es el
    //    total COMPLETO de cargos ⇒ comisiones/intereses/IVA están DENTRO ⇒ se INCLUYEN (excluirlos
    //    rompería el cuadre). El sub-chequeo Σ-por-clase vs nuevos_cargos lo verifica en el recibo.
    //  · msi/diferido → −1: cargo del periodo (si estuviera fuera de nuevos_cargos, la identidad no
    //    habría cerrado). El residual de compras MSI diferidas SIN ancla se reporta explicable.
    //  · credito-diferimiento → +1: SPEC-F2§B3d — el crédito del auto-diferido (dato contractual del
    //    dueño). La compra completa entra como cargo y esta fila la NETEA; queda el 1/3 en
    //    nuevos_cargos. Ancla CALIBRADA contra los 8 PDFs (jamás de memoria): "monto a diferir meses"
    //    (×11) y "a diferir meses en" (×2) ⇒ /a diferir/. El bug que la parió: `/diferid/` NO matchea
    //    "diferiR" — una clase que casi-matchea caía SILENCIOSA al default (cargo). El canario CR
    //    (dry-run) vigila que no vuelva a morir callada.
    //  · transaccion-comun → −1 (default).
    composicionMovimientos: [
      { clase: "pago/credito", ancla: /gracias por su pago|bonificacion|pago recibido|credito por redencion/, accion: "incluir", firma: 1 },
      { clase: "credito-diferimiento", ancla: /a diferir/, accion: "incluir", firma: 1 },
      { clase: "subtotal-capturado", ancla: /^total |^subtotal |total de las transacciones|importe total de las operaciones/, accion: "excluir" },
      { clase: "moneda-extranjera", ancla: /(^| )mn( |$)|dolar|u s a| tc /, accion: "incluir", firma: -1, importe: "ultimo-mxn" },
      { clase: "cargo-financiero", ancla: /comision|interes|iva|impuesto|anualidad|cuota anual/, accion: "incluir", firma: -1 },
      // SPEC-F2§B9 (poda firmada, recibo 0076): se quitó la rama MUERTA `|a \d+ meses` — el ancla de
      // fila se normaliza SIN dígitos (~L383), así que "a 3 meses" llega como "a meses" y `\d+` jamás
      // matchea. Poda sum-neutral (0 filas cambian de clase, verificado en disco). Las ramas vivas quedan.
      { clase: "msi/diferido", ancla: /mensualidad|meses sin inter/, accion: "incluir", firma: -1 },
      { clase: "transaccion-comun", ancla: null, accion: "incluir", firma: -1 },
    ],
  },
  // SPEC-F2§D1 / recibo 0094 — tarjeta de crédito BBVA. La fila de detalle trae DOS fechas
  // explícitas `DD-MMM-YYYY` (operación y cargo) antes de la descripción, y el signo (+ cargo /
  // − abono) como token separado antes del importe. La fecha NO se infiere: día, mes y año son
  // dato del documento (`leerFecha`), y el mes deja de ser inferencia contra el corte.
  bbva: {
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
  },
  // ───────────────────────────────────────────────────────────────────────────
  // SPEC-F1§A2 — CUENTA CORRIENTE (débito). El PRIMER perfil que NO es una deuda.
  //
  // POR QUÉ EXISTE HOY, aunque todavía no lea una sola fila. `_cuentas/santander`
  // YA derivaba la clave `santander-débito` (claveDePerfil, regla 1 firmada C4), pero
  // sin entrada acá caía por FALLBACK B a `generico` — y `generico` declara
  // `convencionSaldo: "deuda"`. Medido en disco antes de escribir esto:
  //
  //     resolverPerfil({institucion:"_cuentas/santander"})
  //       → perfil=generico  via=clave-sin-perfil  convencionSaldo=deuda
  //     deltaSaldo("deuda",  +Σ) = −Σ      ← un DEPÓSITO restando
  //     deltaSaldo("activo", +Σ) = +Σ      ← lo correcto
  //
  // O sea: el sueldo entrando a la cuenta BAJABA el saldo, sin error y con exit 0.
  // Es la misma clase de mentira tranquilizadora que el `--bd` que caía al fixture
  // (recibo 0099) y que el abono que entraba como cargo (recibo 0100): la dirección
  // equivocada, en silencio. Un perfil que sólo declara la CONVENCIÓN ya cierra eso.
  //
  // LO QUE NO APLICA, AUSENTE — NO EN CERO (criterio del encargo). Una cuenta
  // corriente no tiene corte, ni pago mínimo, ni tasa, ni MSI: poner `tasa: 0` o
  // `corte: 0` afirmaría que se midieron y dieron cero. Por eso NO aparecen acá, y
  // por eso la entidad del modelo es `cuenta` —cuyo CAMPOS es exactamente
  // `{saldo}` (verificacion.mjs)— y no `tarjeta`, que aprende los cinco campos de
  // crédito. La diferencia de convención se declara UNA vez, en `convencionSaldo`;
  // no se re-declara en la clave del perfil (sería una segunda copia del hecho).
  //
  // EL LECTOR (recibo 0113). Lo que el recibo 0101 dejó en null porque "las siluetas se
  // CALIBRAN contra el documento y este estado es un PDF de imagen" ya está calibrado —
  // contra los 14 estados reales y por el canal leak-safe (formas, coordenadas y conteos),
  // sin que nadie leyera un monto. Las tres piezas y de dónde salió cada una:
  //
  //   · la FECHA es explícita (`DD-MMM-YYYY`) ⇒ no hay corte que declarar ni mes que inferir;
  //   · el SIGNO sale de la COLUMNA (`DEPOSITO` vs `RETIRO`), leída del encabezado del propio
  //     documento — porque el importe se imprime POSITIVO en las dos;
  //   · el SALDO CORRIDO es el importe de la 3ª columna, y se guarda (`saldo_centavos`).
  //
  // Contraste medido y anotado porque decide el diseño: el CFDI/XML que el banco emite trae
  // los importes EXACTOS pero **no trae signo ni saldo** (los 41 importes vienen positivos y
  // la palabra "saldo" no aparece). O sea que el dato de este PDF no es redundante con el
  // XML: es justo el que al XML le falta.
  // ───────────────────────────────────────────────────────────────────────────
  "santander-débito": {
    id: "santander-débito",
    // (+) abono = entra dinero. `leerCentavos` ya devuelve el valor CON el signo del ledger
    // (la columna lo decidió), así que acá el factor es 1: no hay nada que voltear.
    signo: 1,
    convencionSaldo: "activo",
    minTokens: 3,
    // La fecha trae día, mes Y año: el corte no participa (igual que bbva).
    corte: null,
    esMovimiento(tokens) { return esMovimientoSantanderDebito(tokens, this.minTokens); },
    // ── EL RENGLÓN IMPRESO NO ES LA BANDA DE TINTA (recibo 0214) ──────────────────────────
    // Este emisor imprime descripciones largas que ESTIRAN la celda, y entonces las piezas de
    // un mismo renglón caen en bandas distintas: los importes centrados contra una celda de dos
    // renglones, o la descripción envuelta debajo de la fecha. Las dos mitades fallan
    // `esMovimientoSantanderDebito` por condiciones distintas y el renglón se perdía SIN
    // aparecer en `omitidas` ni en `perdidas` (medido: 6 impresos → 4 capturados, 0 y 0).
    //
    // LISTA CERRADA, CON UN TEST QUE LA FIJA: este hook lo declara `santander-débito` y NADIE
    // más — hermano de `dpiOcr`/`lecturaOcr`/`sinTrazosOcr`/`rayasDeTabla`/`psmOcrPorProducto`.
    // Que otro emisor comparta la causa es una MEDICIÓN, no una analogía: hoy sólo este perfil
    // tiene columnas calibradas con las que vetar una reunión ambigua, y el único corpus donde
    // el defecto está medido es el suyo.
    //
    // El veto es la DISPUTA DE COLUMNA, y es lo que separa esto de aflojar algo: la reunión
    // sólo puede llenar huecos: dos importes peleando por la misma columna la NIEGAN, porque
    // `importesPorColumna` se quedaría con uno en silencio. Quien autoriza al final sigue
    // siendo el CUADRE, exacto para este perfil.
    reunirPartidas(filas, i, cols) {
      return reunirFilaPartida(filas, i, {
        esMovimiento: (tokens) => esMovimientoSantanderDebito(tokens, this.minTokens),
        // Lo que ABRE un renglón de esta tabla es su fecha explícita al frente — el mismo hecho
        // que `leerFecha`, no una segunda definición.
        abreMovimiento: (tokens) => !!parseFechaBBVA(tokens[0]),
        aceptar: (palabras) => {
          const disputadas = columnasDisputadas(palabras, cols);
          return disputadas.length ? `columna-disputada:${disputadas.join("+")}` : null;
        },
      });
    },
    // Calibración POR DOCUMENTO, una sola vez: las columnas se leen del encabezado. Si no
    // está, se RECHAZA nombrado — sin columnas no hay signo, y sin signo no se ingiere.
    calibrar(paginas) { return columnasSantanderDebito(paginas); },
    // El primer pie posterior a ESE encabezado cierra la tabla de la cuenta. Las tablas que el
    // archivo imprime después quedan en el cajón existente; no se pierden ni heredan este mapa.
    limiteDeDetalle(paginas) { return limiteDetalleSantanderDebito(paginas); },
    // ── EL MES SIN MOVIMIENTOS, DECLARADO (SPEC-F2§SD2) ───────────────────────────────
    // Una cuenta puede no moverse en un mes, y el documento lo dice dos veces: la tabla de la
    // cuenta sale con su encabezado seguido de su pie `TOTAL` en cero/cero, y el bloque cierra en
    // cero ligado a la apertura de esa tabla. `extraerMovimientos` consulta este hook SÓLO cuando
    // no quedó ninguna fila cruda, así que no puede tocar un mes con filas: únicamente convierte
    // un `sin-movimientos-reconocidos` en una ingesta de cero filas, con su motivo propio.
    //
    // LISTA CERRADA, CON UN TEST QUE LA FIJA: lo declara `santander-débito` y NADIE más. Es el
    // único perfil cuyo documento imprime las dos declaraciones (la tabla vacía con pie y el
    // bloque con la apertura que las liga), y el único caso está medido en su corpus.
    detalleDeclaradoVacio(paginas, ctx) { return detalleDeclaradoVacioSantanderDebito(paginas, ctx); },
    leerFecha(tokens) { return parseFechaBBVA(tokens[0]); },
    // El importe del MOVIMIENTO es el de la columna DEPOSITO (+) o RETIRO (−). Dos importes
    // de movimiento en la misma fila ⇒ AMBIGUA: se omite, no se elige uno.
    leerCentavos(tokens, palabras, cols) {
      const i = importesPorColumna(palabras, cols);
      if (i.deposito !== null && i.retiro !== null) return null;
      if (i.deposito !== null) return i.deposito;
      if (i.retiro !== null) return -i.retiro;
      return null;
    },
    leerImportePerdido(palabras, cols) { return importeNoParseableSantanderDebito(palabras, cols); },
    // El saldo corrido que el documento imprime en cada fila. Es la única columna de saldo
    // por movimiento de todo el repo, y la que hace auditable la cadena (recibo 0088).
    leerSaldo(tokens, palabras, cols) { return importesPorColumna(palabras, cols).saldo; },
    // [fecha][folio][desc…][importes] ⇒ la descripción es el medio, sin la fecha, sin el
    // folio (NUM puro pegado a la fecha) y sin los importes.
    leerDescripcion(tokens) {
      const resto = tokens.slice(1).filter((t) => formaToken(t) !== "IMPORTE");
      if (resto.length && formaToken(resto[0]) === "NUM") resto.shift(); // el folio
      return resto.join(" ").trim();
    },
    formaTotales: "santander-débito",
    // ── DOS LECTURAS DEL MISMO RASTER, UNA POR REGIÓN (SPEC-F2§H1, recibo 0120) ──
    // La página no es una región tipográfica: son dos. Y acá los papeles salen AL REVÉS que en
    // hsbc — el fondo se queda con la lectura de siempre y lo que cambia es SÓLO el bloque:
    //     sólo psm 6  (lo que el repo hacía) → bloque 3/10 · 150 movimientos · 0 cuadran
    //     sólo psm 11                        → bloque 5/10 · 147 movimientos · 0 cuadran
    //     POR REGIONES (fondo 6 · región 11) → bloque 5/10 · 150 movimientos · 1 CUADRA
    // Ninguna lectura sola da las dos columnas: psm 6 pierde el importe del `SALDO FINAL` en 2
    // de los 10 (la etiqueta aparece, el número no parsea) y psm 11 pierde filas del detalle.
    // La banda la DERIVA `bandaDelBloqueSantanderDebito` de las cuatro filas que el bloque
    // ocupa, nunca de una `y` fija.
    //
    // Y las dos regiones NO se disputan un renglón, medido en los 10: el bloque vive en la
    // página 1 y las filas fechadas en la 2 en adelante — CERO movimientos caen en la banda.
    // Deriva del bloque entre las dos lecturas: 1.7 pt (el margen es 6). Hueco al renglón
    // vecino: 20.4 pt arriba, 33.8 abajo — la banda no puede tragarse a nadie.
    lecturaOcr: {
      fondo: { psm: "6" },
      regiones: [{ lectura: { psm: "11" }, banda: (paginas) => bandaDelBloqueSantanderDebito(paginas) }],
    },
    // ── REFUERZO DEL DETALLE: Vision a dpi DEFAULT, sólo bajo rechazo (recibo 0215) ──────────
    // SEGUNDO miembro de la lista cerrada de `refuerzoDetalleOcr`, y entra con su medición, no por
    // analogía con santander-crédito.
    //
    // QUÉ NO CURÓ LA REUNIÓN, Y POR QUÉ ESTE SÍ. El recibo 0214 cerró el renglón PARTIDO en bandas;
    // sobre `captacion 2026-07` ese defecto no existe — MEDIDO: 0 bandas huérfanas `fecha+folio` en
    // las 6 páginas. Lo que ahí falla es la LECTURA del token de fecha: de 7 bandas con forma de
    // detalle no capturadas, **ninguna** parsea como `DD-MMM-YYYY`, y el daño está en el DÍA
    // (3× `LD-LLL-DDDD`: el primer dígito leído como LETRA · 1× `DDD-LLL-DDDD`: tres dígitos donde
    // caben dos). El mapa de homoglifos de santander-crédito **no alcanza**: sólo traduce el MES, y
    // su regex exige que el día ya sea `\d{1,2}`. Medido: cura 0 de 7.
    //
    // POR QUÉ dpi DEFAULT Y NO 600, medido sobre el mes: a default el bloque forma y el mes CUADRA
    // EXACTO (23 → 28 movimientos); a 600 el bloque NO se forma (`bloque-de-totales-no-formado`) y
    // la compuerta misma lo rechaza (`refuerzo-no-verificable`). Por eso la declaración NO dice dpi
    // — y por eso `refuerzoDetalleOcrDeArtefacto` tuvo que dejar de exigirlo.
    //
    // POR QUÉ COMO REFUERZO Y NO COMO LECTURA PRIMARIA, y es la medición que decide: cambiar la
    // lectura de este perfil a Vision es estrictamente PEOR. Sobre los 16 estados en disco, los
    // CINCO que hoy cuadran DEJAN de cuadrar, y uno pasa a `dia-invalido-para-el-mes` — Vision
    // FABRICA un día que no existe en el mes. El corpus iría de 5 a 4 de 16.
    // El refuerzo no puede hacer eso POR CONSTRUCCIÓN: `disparoDeRefuerzoDetalle` sólo dispara
    // sobre un mes que YA FALLA y `reforzarLecturaPorCuadre` sólo adopta si CUADRA EXACTO y cierran
    // los DOS lados de composición. MEDIDO sobre los 16: 11 disparos · 4 adopciones · **0
    // adopciones sobre un mes que ya cuadraba** (los cinco buenos no disparan siquiera) ⇒ el corpus
    // pasa de **5 a 9 de 16** que cuadran. Las 4 ganancias: captacion 2026-07 (23→28),
    // corriente 2026-05 (4→5), corriente 2026-06 y 2026-07 (1 fila cada uno — y ese cuadre de UNA
    // fila está COMPROBADO real: en cada mes hay exactamente 1 banda con forma de fila de detalle,
    // con su fecha parseando, sobre 170+ bandas; corriente es una cuenta de 1 a 5 renglones al mes).
    refuerzoDetalleOcr: { motor: "vision" },
  },
  // ───────────────────────────────────────────────────────────────────────────
  // SPEC-F2§H1 — TARJETA DE CRÉDITO HSBC. PDFs de IMAGEN: se lee por `--ocr`, nunca solo.
  //
  // Las tres piezas y de dónde salió cada una (los 8 estados reales, canal leak-safe):
  //
  //   · la FECHA es explícita (`DD-MMM-YYYY`, dos por fila) ⇒ no hay corte que declarar ni
  //     mes que inferir, igual que bbva y santander-débito;
  //   · el BLOQUE DE TOTALES es el resumen de flujo CONDUSEF, anclado al marcador de signo
  //     y guardado por su propia ecuación (ver `extraerTotalesHSBC`);
  //   · el SIGNO vive en un ANCLA de la descripción, y NO en una columna.
  //
  // POR QUÉ EL SIGNO ES UN ANCLA Y NO UNA COLUMNA — la decisión que más medición costó, y la
  // que más daño haría al revés (un pago entrando como cargo es el defecto del recibo 0101).
  // El truco de santander-débito NO aplica: el encabezado del desglose declara UNA sola
  // columna `MONTO`, no un par depósito/retiro. Se sondeó la hipótesis posicional —que los
  // abonos caigan a la derecha de un umbral— y **se falsó**: los x2 de abonos y cargos se
  // solapan entre meses y no hay un umbral que parta los 8 estados. Lo que SÍ sostiene la
  // aritmética del propio documento: la Σ de las filas ancladas en `su pago` es EXACTAMENTE
  // el renglón `pagos y abonos` del bloque de totales en 7 de los 8 estados (el octavo es el
  // que ni siquiera forma bloque). Es el mismo camino que amex §B3b, y el mismo criterio de
  // confirmación independiente que usó el recibo 0113 para el signo por columna.
  //
  // `su pago` y NO `/pago/` suelto: la lección de amex está escrita en su tabla — `/pago/`
  // matchea `mercadopago*`, que es un CARGO. Un ancla de más acá convierte una compra en un
  // abono, y el cuadre lo acusaría con el doble del monto.
  //
  // LO QUE NO SE MIDIÓ NO SE DECLARA: no hay `tasa`, `pago`, `msi` ni `limite` en este perfil.
  // `corte` va explícito en null y eso es otra cosa: la fila trae la fecha completa, así que
  // el corte NO PARTICIPA (una medición, no una ausencia).
  //
  // ── POR QUÉ ESTE PERFIL NO DECLARA `esMovimiento`, con las cuatro mediciones que lo deciden ──
  //
  // La silueta EXISTE y está calibrada (`esMovimientoHSBC`, arriba, exportada y probada). Lo que
  // NO alcanza es la LECTURA de la columna del monto, y por eso el lector queda sin cablear:
  //
  //  1. El desglose vive dentro de celdas CON BORDES, y el OCR pega esos filetes al importe
  //     (`[$…`, `|+[$…`, `#+[$…`). Con la lectura del repo (`--psm 6`) parsean 17 de 30 montos
  //     de fila fechada en los 8 estados. Subir el DPI NO lo cura: 300/450/600 dan 57/55/61
  //     importes en el mismo estado — la escalera de DPI que el plan proponía está MEDIDA Y
  //     FALSADA acá, el cuello no es la resolución. **REMEDIDA ENTERA en el recibo 0130**, sobre
  //     los 8 y con las regiones ya construidas: 387/388/394 importes y **60/60/60** filas
  //     fechadas a 300/450/600 — plana, y a 600 el BLOQUE se pierde en uno (7/7/6). Tampoco la
  //     mueven `-gray`, `-mono` ni `--oem 1`: los 8 dan forma Y confianza IDÉNTICAS.
  //  2. `--psm 11` sí lee el desglose pero DESTRUYE el bloque de totales: la columna del
  //     marcador desaparece en los 8. **Esto ya NO es un límite: es `lecturaOcr`, abajo.**
  //  3. Ni tomando lo mejor de las dos cierra el CUADRE. Sigue vigente, y el recibo 0119 lo
  //     midió otra vez con la lectura por regiones ya construida: el lado de los ABONOS cierra
  //     EXACTO en 8 de 8 contra `TOTAL ABONOS`, y el de los CARGOS no cierra en ninguno —
  //     el importe de `TOTAL CARGOS` es ilegible en 4 de 8 y en el resto se lee POR DEBAJO
  //     del umbral de duda del propio repo (`UMBRAL_DUDA`=60).
  //     **EL RECIBO 0129 MOVIÓ EL DESBLOQUEANTE, Y HAY QUE LEER ESTO ANTES DE INTENTARLO OTRA
  //     VEZ.** 0119 dejó escrito que faltaba UNA cosa —leer ese importe— y que con él "el lado
  //     de los abonos ya cierra". La primera mitad es cierta; la segunda esconde el problema
  //     grande. Con el alcance y la columna del desglose ya derivados del documento
  //     (`alcanceDelDesgloseHSBC`), medido sobre los 8: en la columna de MONTO **no sobrevive
  //     NI UNA fila de cargo**. Las que sí sobreviven son las de `su pago`, y por eso los
  //     abonos cuadran 8/8. O sea: aunque el pie se leyera perfecto, del otro lado del cuadre
  //     no hay nada que sumar. El desbloqueante NO es un token: son las filas.
  //     Y el FILETE no se quita renombrándolo — se MIDIÓ, 48 lecturas (3 dpi × 2 configs × 8):
  //     sale `[` ×19, `(` ×3, `+` ×2, `|` ×2, `/` ×1 y **DÍGITO pegado antes del `$` ×4**. Con
  //     `tessedit_char_blacklist` (la palanca que 0119 dejó como "lo primero que probaría
  //     mañana") el pie pasa de 0-1 a 4-5 de 8 **con confianza 0**, y en uno de esos casos el
  //     filete vuelve como dígito con confianza 69 — por ENCIMA del umbral. Cambia un fallo
  //     ruidoso por uno silencioso: por eso `argsTesseract` sigue llevando sólo el `psm`.
  //  4. Y cablearlo igual sería PEOR QUE NO TENERLO: como este bloque exige su propia ecuación
  //     antes de devolverse, la guarda 1 de §B10 (`identidadInternaVerde`) queda verde SIEMPRE, y
  //     el descuadre de los 8 meses se tipifica `descuadre-explicable` ⇒ INGERIBLE. Se midió en
  //     vivo: 7 de 8 meses entrarían con 1 a 4 movimientos cada uno, marcados "explicable". Ese
  //     veredicto existe para un residuo DIAGNOSTICADO y acotado (el MSI de amex, §B10), no para
  //     "no leímos la mayor parte del detalle". Sería meter un histórico de transacciones
  //     incompleto con cara de tipificado.
  //
  // Lo que sí queda cableado —y es lo que este perfil aporta— es el BLOQUE DE TOTALES. Mientras
  // no haya lector, `extraerMovimientos` rechaza NOMBRADO (`perfil-sin-lector-de-movimientos`) y
  // ningún estado de HSBC entra: exactamente la forma en que el recibo 0101 dejó a
  // `santander-débito` hasta que su lectura estuvo a la altura.
  // ───────────────────────────────────────────────────────────────────────────
  hsbc: {
    id: "hsbc",
    signo: -1,
    convencionSaldo: "deuda",
    // D9 — el cierre de hsbc es «pago para no generar intereses» (`extraerTotalesHSBC`: con
    // «saldo deudor total» la ecuación del bloque no cierra en ninguno de los 8), lo REVOLVENTE.
    cierreEs: "pngi",
    minTokens: 4,
    corte: null,
    formaTotales: "hsbc",
    // ── DOS LECTURAS DEL MISMO RASTER, UNA POR REGIÓN (SPEC-F2§H1, recibo 0119) ──
    // La página no es una región tipográfica: son dos, y ningún `psm` gana las dos. MEDIDO
    // sobre los 8 estados con el código de acá:
    //     sólo psm 6   → bloque 7/8 · 19 movimientos      (el desglose se pierde)
    //     sólo psm 11  → bloque 0/8 · 24 movimientos      (el bloque se pierde)
    //     por regiones → bloque 7/8 · 24 movimientos      (lo que ninguna da sola)
    // El FONDO es psm 11 porque el desglose es casi toda la página; la REGIÓN es la banda del
    // bloque, que `bandaDelBloqueHSBC` DERIVA del documento (la columna del marcador), nunca
    // de una `y` fija. Las dos regiones no se disputan un renglón: medido, cero filas fechadas
    // del desglose caen dentro de la banda del bloque.
    lecturaOcr: {
      fondo: { psm: "11" },
      regiones: [{ lectura: { psm: "6" }, banda: (paginas) => bandaDelBloqueHSBC(paginas) }],
    },
    // ── LA TERCERA COSA QUE ESTE EMISOR DECLARA SOBRE CÓMO SE LEE: CON QUÉ CAPAS ──
    // No es una preferencia ni una comodidad: los PDF de HSBC son TRES CAPAS (fondo JPEG +
    // texto como stencils bilevel de 300 dpi + las rayas de la tabla como TRAZOS VECTORIALES),
    // y el rasterizador pinta la tercera ENCIMA de la segunda. El «filete» que 0129 midió
    // pegado a los importes NO es tinta del escaneo: es un trazo con coordenadas exactas que
    // el documento declara como objetos aparte. Ver `lib/pdf-trazos.mjs`.
    // LA LISTA ES CERRADA Y NO SE AMPLÍA POR ANALOGÍA — está MEDIDO que no transfiere:
    // `corriente 2026-01` sigue `bloque-de-totales-no-formado` y `fiesta 2026-01` sigue con su
    // pie no reconocido, CON y SIN trazos. Sus bloqueos son de otra clase.
    sinTrazosOcr: true,
    // ── EL LECTOR DE FILA, POR FIN CABLEADO (ver el bloque de arriba) ──
    // Las cuatro mediciones que lo tenían sin cablear decían todas lo mismo: la columna de
    // MONTO no entregaba ni una fila de cargo. Las dos causas resultaron ser geometría, no
    // ausencia de texto — el trazo fundido con el importe (que `sinTrazosOcr` quita) y la
    // ventana simétrica que buscaba del lado equivocado (ver `montoDelDesgloseHSBC`).
    esMovimiento(tokens) { return esMovimientoHSBC(tokens, this.minTokens); },
    // El desglose se ENCIERRA entre su encabezado y su pie, los dos declarados por el
    // documento. Las tres consultas salen de UNA sola derivación (`alcanceHSBC`, memoizada):
    // tres definiciones de "dónde está el desglose" se separarían, y la que se quede atrás
    // mandaría a sumar filas de otra tabla.
    calibrar(paginas) { return alcanceHSBC(paginas); },
    inicioDeDetalle(paginas) {
      const a = alcanceHSBC(paginas);
      if (!a.ok) return null;
      const e = a.encabezados[0];
      return { pagina: e.pagina, fila: e.fila };
    },
    limiteDeDetalle(paginas) {
      const a = alcanceHSBC(paginas);
      if (!a.ok) return null;
      return { pagina: a.pie.pagina, fila: Math.min(a.pie.filaCargos, a.pie.filaAbonos) };
    },
    leerFecha(tokens) { return parseFechaBBVA(tokens[0]); },
    // El importe sale de la COLUMNA que el encabezado de ESA sección declara, no de la
    // posición del token en la fila: el detalle viene seccionado por plástico y cada sección
    // reimprime su encabezado.
    leerCentavos(tokens, palabras, ctx, pos) {
      const col = esFilaDelDesgloseHSBC(ctx, pos.pagina, pos.fila);
      if (!col.dentro) return null;
      return montoDelDesgloseHSBC(palabras, col);
    },
    // SPEC-F2§H1 (C3) — LA COMPRA NUEVA A MESES QUE EL PIE CUENTA Y LA TABLA C NO IMPRIME. Hook de
    // LISTA CERRADA (sólo este perfil, con test): lee las tablas A y devuelve sus renglones «1 de N»
    // del periodo. NO entra a ninguna suma por sí mismo: quien decide es `compras-nuevas-a-meses.mjs`,
    // que lo consulta SÓLO cuando la primera lectura no cuadra y adopta todos o ninguno, con el
    // cuadre exacto y los dos lados como juez. Ver `comprasNuevasAMesesHSBC`.
    comprasNuevasAMeses(paginas, ctx) { return comprasNuevasAMesesHSBC(paginas, ctx); },
    // [fecha-operación][fecha-cargo][desc…][importe] ⇒ la descripción es el medio, sin las dos
    // fechas y sin los importes. Si la segunda fecha no se leyó, no se descarta un token de
    // descripción a ciegas: se comprueba. Misma forma que santander-crédito, por la misma razón.
    leerDescripcion(tokens) {
      const resto = tokens.slice(1).filter((t) => formaToken(t) !== "IMPORTE");
      if (resto.length && parseFechaBBVA(resto[0])) resto.shift(); // la fecha de cargo
      return resto.join(" ").trim();
    },
    // EL SIGNO ES UN ANCLA DE LA DESCRIPCIÓN, NO UNA COLUMNA (medido, ver el bloque de arriba):
    // el encabezado declara UNA sola columna `MONTO` y la hipótesis posicional se FALSÓ. Lo que
    // sostiene el ancla es la aritmética del propio documento — la Σ de las filas ancladas en
    // `su pago` es EXACTAMENTE el renglón `pagos y abonos` del bloque en 7 de los 8.
    // `(^| )su ?pago` (incluye la fusión OCR `supago`) y NUNCA `/pago/` suelto: la lección
    // de amex está escrita en su tabla —
    // `/pago/` matchea `mercadopago*` y `pago de anualidad`, que son CARGOS. Un ancla de más
    // acá convierte una compra en un abono, y el cuadre lo acusa con el DOBLE del monto.
    // EL JUEZ NO ES ESTA TABLA, ES EL CUADRE: si un ancla falta, la Σ no da contra `TOTAL
    // ABONOS` y el estado no entra. Por eso puede ser corta sin ser optimista.
    composicionMovimientos: [
      { clase: "pago/credito", ancla: /(^| )su ?pago|pago recibido|bonificacion|(^| )abono/, accion: "incluir", firma: 1 },
      { clase: "transaccion-comun", ancla: null, accion: "incluir", firma: -1 },
    ],
    // Compat de introspección: el modo `hsbc` NO usa el camino same-row de `etiquetasTotales`.
    etiquetasTotales: {
      saldo_anterior: /adeudo del periodo anterior/,
      cargos: /cargos y compras/,
      pagos: /pagos y abonos/,
      saldo_cierre: /pago para no generar/,
    },
  },
  // SPEC-F2§B11 — TARJETA DE CRÉDITO Santander (Fiesta Rewards · likeu · Unique Rewards).
  //
  // La clave `santander-crédito` la derivaba `claveDePerfil` desde siempre (regla 2), pero
  // sin entrada acá caía por FALLBACK B a `generico`, que no declara totales ⇒ los 21
  // estados se rechazaban por `perfil-sin-asercion`. Correcto, y ése era el bloqueo.
  //
  // UN SOLO LECTOR PARA LOS TRES PRODUCTOS, y no por comodidad: medido por el canal
  // leak-safe sobre los 21 estados, los tres imprimen el MISMO resumen (`ADEUDO DEL PERIODO
  // ANTERIOR`, `SALDO DEUDOR TOTAL`, `SALDO CARGOS A MESES`, `LÍMITE DE CRÉDITO`, `IVA DE
  // INTERESES Y COMISIONES`) en las mismas columnas (x≈300 y x≈589), y la misma firma
  // dominante de fila (`TXT|IMPORTE`). Lo que los separa no es la plantilla: es cuánto se
  // usaron. Por eso NO hay tres perfiles ni hooks por producto — habría sido tres copias del
  // mismo hecho, y la nota del recibo 0113 ("no hay silueta única: se miden por producto")
  // queda ENMENDADA por la medición, que es como debe corregirse.
  //
  // LA FECHA ES EXPLÍCITA, y por eso no hay corte que declarar. La fila arranca con
  // `DD-MMM-YYYY` — el MISMO token compuesto de bbva y de santander-débito, así que
  // `parseFechaBBVA` se reusa y NO se duplica. El estado imprime DOS fechas (operación y
  // aplicación, como bbva); la que manda es la primera.
  //
  // EL SIGNO NO ESTÁ EN LA FILA. Medido sobre las 159 filas capturadas de Fiesta: CERO traen
  // un token `+`/`-`, CERO traen el importe con signo pegado. O sea que el truco de la
  // COLUMNA (santander-débito) no aplica —una tarjeta tiene UNA columna de importe— y el del
  // TOKEN DE SIGNO (bbva) tampoco. Queda la TABLA DE COMPOSICIÓN por ancla, igual que amex
  // (§B3b), con el CARGO como default. Ver `composicionMovimientos`.
  //
  // ── POR QUÉ ESTE PERFIL **NO** DECLARA `lecturaOcr`, con las mediciones que lo deciden ──
  //
  // La banda de sus dos bloques EXISTE y está calibrada (`bandasDeTotalesSantanderCredito`,
  // exportada y probada). Lo que la medición sobre los 17 estados reales dice es que la lectura
  // por regiones acá **no compra nada**, y que cablearla METERÍA documentos sin cuadrar:
  //
  //  1. LA REGIÓN NO APORTA. Medido, `fondo psm 11 + región psm 6` da EXACTAMENTE lo mismo que
  //     `psm 11` sola (bloque 10/17 · 482 movimientos): donde el psm 6 localiza los bloques, el
  //     psm 11 ya los tenía. Y al revés (`fondo psm 6 + región psm 11`) el bloque sube a 10/17
  //     pero el detalle se queda en los 150 movimientos del psm 6 — peor, no mejor.
  //  2. CERO DE LOS 17 CUADRAN, en NINGUNA de las cuatro configuraciones. Y las que forman más
  //     bloque lo hacen metiendo documentos como `descuadre-explicable`: 5 con `psm 11`, 2 con
  //     la combinación. Ese veredicto es para un residuo DIAGNOSTICADO y acotado (el MSI de
  //     amex, §B10), no para "no leímos bien el detalle".
  //  3. EL PIE NO SIEMPRE DICE `TOTAL DE CARGOS`. En 8 de los 17 el documento entrega
  //     `TOTAL CARGOS`, sin el `DE` — y eso **no es la lectura**: sale igual a 300 y a 450 dpi
  //     con psm 6 y con psm 11 (cuatro lecturas, mismo resultado, y el importe del pie cae en
  //     la MISMA columna en las dos variantes). Ninguna región arregla una palabra que el
  //     documento no imprime. Se midió la cura: con el ancla ensanchada el bloque sube a
  //     **17 de 17** — y siguen cuadrando **CERO**, con **10** entrando tipificados. O sea que
  //     el ancla NO es el desbloqueante: es una trampa que cambiaría 17 rechazos nombrados por
  //     10 ingestas tranquilizadoras.
  //  4. Y `likeu` SÍ da filas: el cero del recibo 0117 ("ni una fila fechada ni el pie") se
  //     midió con `psm 6`. Con `psm 11` sus 7 estados dan de 22 a 36 filas fechadas y su pie.
  //     Es una MEDICIÓN NUEVA que enmienda ese límite, no una cura: siguen sin cuadrar.
  //
  // El desbloqueante de esta tarjeta es el DETALLE, no el bloque. Hasta que la Σ de las filas
  // dé contra el pie que el banco imprime debajo de ellas, este perfil no lee dos veces.
  // ───────────────────────────────────────────────────────────────────────────
  "santander-crédito": {
    id: "santander-crédito",
    // Tarjeta de crédito: el importe (+) del estado es un cargo ⇒ ledger negativo. Con tabla
    // de composición el signo lo pone la CLASE, y este factor no llega a aplicarse; se declara
    // igual porque es la convención del emisor y `deltaSaldo` la lee.
    signo: -1,
    convencionSaldo: "deuda",
    // D9 — el cierre es el «SALDO DEUDOR TOTAL» del resumen: la DEUDA TOTAL.
    cierreEs: "total",
    minTokens: 3,
    // La fecha trae día, mes Y año: el corte NO participa de resolver el mes (igual que bbva
    // y santander-débito). No se declara `corte: 19` ni nada por el estilo — sería afirmar una
    // medición que no se hizo, y encima una que el documento vuelve innecesaria.
    corte: null,
    // SPEC-F2§B11 — la RESOLUCIÓN a la que estos estados se dejan leer. MEDIDA, no elegida: con
    // el default de 300 dpi el mes más movido capturó 8 movimientos, y a 450 capturó 46 con el
    // resto del cableado idéntico. Y la escalera NO es monótona — 600 devuelve lo mismo que 300
    // y peor que 450 —, así que esto es un hecho de ESTA familia de documentos y no una regla
    // general: por eso vive en el perfil y no en el default de `extraerPaginas`, que es lo que
    // leen `_cuentas/santander` y `hsbc`. `--dpi` explícito la pisa.
    dpiOcr: 450,
    // Este refuerzo sólo se pide cuando la primera lectura ya nombró
    // `importe-del-pie-ilegible`. Vision a 600 dpi leyó el glifo 5 del caso LikeU que Vision a
    // 450 dpi devolvió como S; no hay mapa S→5 ni parser numérico alterno.
    // `reforzarLecturaPorPie` exige que esta segunda lectura forme el pie y después el cuadre
    // normal vuelve a juzgar la lectura completa. Declararlo en este perfil evita cambiar de
    // rebote débito y HSBC, donde 600 dpi no generalizó en la medición.
    refuerzoPieOcr: { motor: "vision", dpi: 600 },
    // SPEC-F2§B11-GEO — a este emisor se le LEEN las rayas de su capa vectorial, y se le adjuntan
    // a cada página (`extraerPaginas({rayas:true})`, vía `rayasDeArtefacto`). Es la tercera fuente
    // del alcance, abajo en `limiteDeDetalle`.
    //
    // NO CONFUNDIR CON `sinTrazosOcr`, que este perfil **no** declara: aquélla QUITA los trazos
    // antes de rasterizar (el mal de hsbc, tinta que estorba) y ésta los LEE (borde que informa).
    // Que la rejilla de santander INFORME está razonado; que ESTORBE no está medido, y el bloque
    // (f) de `ops/dev/sondeo.sh` existe para medirlo antes de que nadie lo suponga.
    rayasDeTabla: true,
    // SPEC-F2§B11 — la SEGMENTACIÓN del fondo, declarada POR PRODUCTO (la QUINTA hermana,
    // `psmOcrDeArtefacto`). El perfil es UNO para los tres plásticos (0117), pero el detalle no
    // se deja leer igual por los tres. MEDIDO (recibo 0208, los 9 estados de cada carpeta, por el
    // sondeo con el cableado real):
    //   · `likeu` con el `psm` default (6): CERO filas capturadas y CERO renglones de pie en 8 de
    //     9 estados — su detalle no imprime `DD-MMM-YYYY` legible con esa segmentación (0120 ya lo
    //     había medido: «con `psm 11` sus 7 estados dan de 22 a 36 filas fechadas y su pie»).
    //   · `likeu` con `psm 11`: 22-40 filas capturadas Y su pie leído en 9 de 9 ⇒ el CUADRE
    //     puede juzgar cada estado (hoy: 0/9 cuadran — el juez trabajando, no una cura).
    //   · `unique rewards` con la de siempre: pie formado en 5 de 7 — en 07 y 08 la ETIQUETA
    //     del pie no aparece en el TSV (`renglonesDePie`=0) y el estado sale
    //     `totales-incompletos`, que AFIRMA que el documento no entregó totales: falso, la
    //     etiqueta está impresa (0208, la clase de motivo falso de 0121/0131/0206). Con
    //     `psm 11`: pie formado en 7 de 7 y el CUADRE puede juzgar los 7 (hoy 0/7; filas:
    //     08: 3→24 · 07: 30→47 · 06: 15→52 · 03/04: 7→6 · 09: 34→31 · 05: 4→4). Que ninguno
    //     cuadre no es argumento en contra: el motivo con que NO entran pasa de falso a
    //     verdadero, y un mes futuro que lea limpio ya tiene juez.
    //   · Fiesta lee filas y pie con la de siempre (0208: pie en 7 de 9; 02 sin etiqueta en el
    //     TSV y 08 sin `saldo_cierre` — sus huecos quedan declarados en el recibo): moverla
    //     sería cambiar lo que funciona por analogía, que es lo que esta lista cerrada existe
    //     para impedir.
    // La lista es CERRADA y un test la fija: un producto que no está acá se lee con la lectura
    // default, y agregar uno pide su propia medición, jamás una analogía.
    psmOcrPorProducto: { likeu: "11", "unique rewards": "11" },
    // SPEC-F2§B11-refuerzo — la SEXTA hermana de dpi/lecturas/sin-trazos/rayas/psm: la segunda
    // lectura OCR COMPLETA con la que se intenta CERRAR un descuadre del detalle. MEDIDO sobre los
    // 25 estados de esta familia (scout 2026-09-27): Vision a 600 dpi sube el cuadre de 1/25 a
    // 10/25 (cierra 8 descuadres y 2 no-verif; quedan 14 descuadres que ningún motor único
    // resuelve). Es el MOTOR, no el dpi: tesseract a 450 y a 600 deja el mismo descuadre.
    //
    // SE DISPARA SÓLO ante un descuadre real (`ver.verificable && !ver.ok`) y se ADOPTA SÓLO si la
    // segunda lectura CUADRA EXACTO contra los totales que ella forma — la compuerta exacta
    // descuadre→cuadre vive en `lib/reforzar-lectura.mjs` (PURO). Fail-safe por construcción: sólo
    // convierte un descuadre en un cuadre, jamás al revés. Cambiar de motor cambia QUÉ SE LEYÓ,
    // jamás QUIÉN JUZGA: perfil, aserción, cuadre exacto y §B10 corren idénticos sobre la adoptada.
    //
    // LA LISTA ES CERRADA y un test la fija: este perfil es el ÚNICO miembro hoy. Vision NO se
    // extiende a débito (REGRESA: pierde la partición por regiones y rompe
    // `bloque-de-totales-no-formado`) ni a HSBC (ya medido inútil, recibos 0132/0151). Ampliarla
    // es una MEDICIÓN nueva, jamás una analogía.
    refuerzoDetalleOcr: { motor: "vision", dpi: 600 },
    // SPEC-F2§B11-COLUMNA — la SÉPTIMA hermana, y la única que no es una lectura nueva: cuando la
    // producción Y el refuerzo de página completa ya fallaron, se RELEE SÓLO la columna de importes
    // del detalle con el MISMO motor y dpi del refuerzo (no se declaran de nuevo: son los de arriba),
    // recortada por la tabla dibujada en tramos de ≤ `renglones` renglones. `celdas` son las celdas
    // finales de la rejilla que forman el monto con su signo. MEDIDO (diagnóstico de unique 2026-06):
    // Vision 600 no devuelve los importes de 19 renglones de la página entera y sí los del recorte —
    // 64 filas y cuadre exacto por los dos lados—; 10/15/20/25 renglones curan, 30 o la tabla entera
    // vuelven a perder una fila; las 25 rejillas de detalle de las tres tarjetas dibujan las mismas
    // seis verticales (signo + importe = las dos finales). Se ADOPTA sólo con la compuerta del
    // refuerzo (cuadre exacto, los dos lados). LISTA CERRADA con test: ver `relectura-columna.mjs`.
    relecturaColumnaOcr: { renglones: 20, celdas: 2 },
    // SPEC-F2§B11-FRANJA — la OCTAVA hermana, la misma clase de cura en el otro extremo de la tabla:
    // cuando la producción, el refuerzo y la columna ya fallaron, se relee la franja de las `celdas`
    // INICIALES del detalle (fecha de operación · fecha de cargo · descripción) con el MISMO motor y
    // dpi del refuerzo, en tramos de ≤ `renglones`, y se RELLENAN SÓLO las celdas que el refuerzo dejó
    // vacías, ancladas a la altura de su renglón dibujado. MEDIDO (diagnóstico de likeu 2026-08):
    // Vision 600 no devuelve las fechas de 15 renglones de la página entera y sí las del recorte —
    // 51 de 51 renglones, importes intactos—; anclado, 10/15/20/30 renglones y la tabla entera dan
    // 51; neutro en los otros 10 meses medidos. Se ADOPTA sólo con la compuerta del refuerzo, y es
    // también la base de `--base-refuerzo` en el carril manual. LISTA CERRADA con test: ver
    // `relectura-franja.mjs`.
    relecturaFranjaOcr: { renglones: 20, celdas: 3 },
    // SPEC-F2§B11-SIGNO — LA DIRECCIÓN QUE EL BANCO IMPRIME EN SU CELDA DE SIGNO (propuesta, no
    // ratificada). Cada renglón del detalle trae un glifo en la celda dibujada junto al importe —la
    // 2ª contando desde la derecha, la misma que §B11-COLUMNA mide como «signo + importe»—: `+` en
    // los cargos, `-` en los abonos. Ningún motor de OCR lo entrega; el archivo SÍ, como un SELLO de
    // 1 bit que se lee exacto de su capa estructural (`glifo-de-signo.mjs`, `celda-de-signo.mjs`).
    // MEDIDO (diagnóstico de Fiesta 2026-02, 25 estados de las tres tarjetas): 829/829 renglones con
    // glifo legible, 0 ambiguos, 25/25 abonos con ancla traen `-`, y los 3 abonos SIN ancla que el
    // capitán invirtió a mano contra el papel traen `-`.
    //
    // `firmas` es la convención del banco para ESTA tarjeta: `+` aumenta la deuda (cargo, −1 en el
    // ledger), `-` la baja (abono, +1). La PRECEDENCIA vive en `componer`: el ancla se CORROBORA (si
    // el signo la contradice, la composición se NIEGA con `signo-contradice-ancla`, nombrando las
    // filas); el DEFAULT cede al signo; sin signo legible la fila se compone como siempre. Las rayas
    // y los sellos llegan por `rayasDeTabla`: es la misma lectura del archivo. LISTA CERRADA con test:
    // que otro emisor imprima su signo en una celda es una MEDICIÓN, no una analogía.
    signoEnCelda: { celda: 2, firmas: { "+": -1, "-": 1 } },
    leerSigno(fila, pagina) { return signoDeFila(fila, pagina, { celda: this.signoEnCelda.celda }); },
    esMovimiento(tokens) { return esMovimientoSantanderCredito(tokens, this.minTokens); },
    // SPEC-F2§B11-RAYA — el borde derecho de la tabla, leído como un glifo pegado al importe, se
    // quita SÓLO con la raya vectorial debajo (ver `cierreSobreRaya`). Las rayas las adjunta
    // `rayasDeTabla`; sin ellas el hook no tiene evidencia y no repara nada. LISTA CERRADA: lo
    // declara este perfil y nadie más, y que otro emisor comparta el daño es una MEDICIÓN.
    repararCierre(fila, pagina) {
      return cierreSobreRaya(fila, pagina?.rayas, { esMovimiento: (t) => this.esMovimiento(t) });
    },
    // SPEC-F2§B11-PARTIDA — la fila partida en dos bandas, con la pieza (el importe) en la banda de
    // ARRIBA de sus fechas, se reúne SÓLO si la tabla dibujada lo autoriza (media celda, columnas
    // disjuntas; ver `reunirPiezaDeArriba`). El juez de «ya se lee» es el del perfil CON su
    // reparación de la raya: una fila que esa reparación captura no es una fila partida. Segundo
    // miembro de la LISTA CERRADA de `reunirPartidas`, con su propia medición: que la causa se
    // parezca a la de débito no la hizo heredar su reunión (barre hacia abajo, y acá eso pega el
    // importe de la fila vecina).
    reunirPartidas(filas, i, _ctx, pagina) {
      return reunirPiezaDeArriba(filas, i, {
        seLee: (fila) => this.esMovimiento(fila.map((w) => w.texto)) || this.repararCierre(fila, pagina)?.ok === true,
        // Lo que ABRE un renglón es su fecha al frente — la MISMA definición que `leerFecha`.
        abreMovimiento: (tokens) => !!parseFechaSantanderCredito(tokens[0]),
        rayas: pagina?.rayas,
      });
    },
    // SPEC-F2§B11-FNL — la fila del detalle cuya FECHA llegó dañada sale OMITIDA
    // `fecha-no-legible` en vez de desaparecer en silencio. Sólo se consulta donde `esMovimiento`
    // ya dijo NO y dentro del alcance; no lee la fecha, no le da clase y no suma. LISTA CERRADA con
    // test: que otro emisor pierda filas igual es una MEDICIÓN, no una analogía.
    filaConFechaIlegible(tokens) { return filaConFechaIlegibleSantanderCredito(tokens, this.minTokens); },
    // LA ESTRUCTURA DE LA PÁGINA, INFERIDA UNA VEZ POR DOCUMENTO, y puesta a disposición de los
    // lectores de fila. Ver el bloque `DÓNDE ESTÁ LA TABLA, INFERIDO DE LA PÁGINA`.
    // NO ES FAIL-CLOSED como el `calibrar` de `santander-débito`: allá la calibración decide el
    // SIGNO y sin ella el estado entero entraría al revés; acá decide un refuerzo, y devolver
    // `ok:false` rechazaría documentos que hoy entran. `ok:true` dice «se miró»; lo que se halló
    // (o no) viaja adentro, con su motivo.
    calibrar(paginas) { return estructuraInferida(paginas); },
    // El detalle que el pie totaliza termina donde el documento imprime su pie. Lo de después
    // es la sección A MESES, de la misma forma y de otro bucket. Ver `limiteDetalleSantanderCredito`.
    //
    // TRES FUENTES, EN ESTE ORDEN, Y EL ORDEN ES LA DECISIÓN.
    //
    //  1. la REDACCIÓN (`REDACCIONES_DE_PIE`): cuando el banco imprime su etiqueta, ésa es su
    //     palabra y no hay evidencia mejor.
    //  2. la ESTRUCTURA DEL TEXTO (§B11-EST, recibo 0148): el renglón que cierra la banda de la
    //     tabla colgando de su misma columna de importes y sin traer fecha. Va segunda porque
    //     está MEDIDA como no-inventora: donde ella y el literal hablan, coinciden, cero
    //     discrepancias. Lo que también se midió es que casi nunca habla acá (1 de 9).
    //  3. la GEOMETRÍA (§B11-GEO): la tabla que el documento DIBUJA. Va tercera porque es la
    //     evidencia que todavía no tiene medición sobre estos documentos — y va, y no se queda
    //     afuera, porque es la única que NO pasa por el OCR: 6 900 a 10 800 líneas por documento
    //     que se leen exactas mientras los importes se leen mal.
    //
    // NINGUNA COMPITE CON LA ANTERIOR: cada una ocupa el hueco que la de arriba deja VACÍO. De ahí
    // sale la propiedad que hace que agregar una tercera no pueda romper nada — un límite sólo
    // QUITA filas de una Σ abierta, jamás las agrega —, y de ahí sale también que donde hoy hay
    // límite nada cambie: no se consulta.
    limiteDeDetalle(paginas) {
      return limiteDetalleSantanderCredito(paginas)
        ?? estructuraInferida(paginas).pie
        ?? limiteGeometricoInferido(paginas);
    },
    leerFecha(tokens) { return parseFechaSantanderCredito(tokens[0]); },
    // EL IMPORTE SALE DE LA COLUMNA, NO DEL ORDEN DE LOS TOKENS.
    //
    // La regla vieja era «el último de la fila», y su medición (159 filas de Fiesta: 150 con un
    // importe, 9 con dos, y en las de dos el de más a la derecha era el bueno) describe UNA
    // familia de documentos. Medido el 2026-09-16 sobre nueve estados de `likeu`: **16 de 42
    // filas capturadas traen más de un importe**, y ahí «el último» no es una regla — es una
    // apuesta sobre cuál columna quedó más a la derecha. Cuál es el bueno lo dice el DOCUMENTO:
    // el que cuelga de la columna en la que esa tabla alinea sus importes.
    //
    // LA COLUMNA DESEMPATA, JAMÁS VETA, y es una diferencia deliberada con §D1. Allá una columna
    // `MONTO` declarada y vacía NIEGA, porque el renglón del cajón ya está FUERA del cuadre y
    // negarlo no le quita nada a nadie. Acá el renglón ES un movimiento: dejarlo caer le quita
    // una fila a la Σ que este encargo entero existe para cerrar. Cero importes bajo la columna,
    // o varios, ⇒ se vuelve a la regla de siempre. Sólo cuando hay EXACTAMENTE UNO la columna
    // decide, que es el caso en que hay algo que decidir.
    leerCentavos(tokens, palabras, ctx, pos) {
      // CF3: el último token con miles con PUNTO se lee con la coma repuesta (identidad sobre
      // todo importe legal). La COLUMNA no se reinterpreta: sigue desempatando con su regla.
      const ultimo = parseImporteACentavos(textoDeImporteSantanderCredito(tokens[tokens.length - 1]));
      if (!palabras || !pos || !ctx) return ultimo;
      const enColumna = importesEnLaColumna(palabras, columnaDeLaFila(ctx, pos.pagina, pos.fila));
      if (enColumna.length !== 1) return ultimo;
      const v = parseImporteACentavos(enColumna[0].texto);
      return v === null ? ultimo : v;
    },
    // [fecha-op][fecha-aplicación][desc…][importe] ⇒ la descripción es el medio, sin las dos
    // fechas y sin los importes. Si la segunda fecha no se leyó, no se descarta un token de
    // descripción: se comprueba.
    leerDescripcion(tokens) {
      // El importe de cierre no es descripción, tampoco cuando llegó con miles con PUNTO (CF3).
      const ult = tokens.length - 1;
      const resto = tokens.slice(1).filter((t, i) => formaToken(i + 1 === ult ? textoDeImporteSantanderCredito(t) : t) !== "IMPORTE");
      if (resto.length && parseFechaSantanderCredito(resto[0])) resto.shift(); // la fecha de aplicación
      return resto.join(" ").trim();
    },
    // Ninguna tarjeta imprime saldo por movimiento: `saldo_centavos` queda en null, como en
    // amex y bbva. (Control explícito en los tests: sólo el débito lo llena.)
    formaTotales: "santander-crédito",
    // SPEC-F2§B11 — TABLA DE COMPOSICIÓN. El default es CARGO y las excepciones son los
    // créditos. Anclas CALIBRADAS contra los 21 estados por el canal leak-safe (jamás de
    // memoria): de 159 filas capturadas en Fiesta, sólo 7 matchean algún ancla de crédito
    // (`PAGO POR TRANSFERENCIA` ×3, `ABONO` ×4) y 152 caen al default.
    //
    // NO se copian las anclas de amex: su vocabulario (`gracias por su pago`, `credito por
    // redencion mr`) da CERO hits acá, y arrastrarlo habría sido un ancla muerta que nadie
    // vuelve a mirar. NO `/pago/` suelto: matchearía `mercadopago*` y `pago de anualidad`
    // (que son CARGOS) — el mismo pozo que §B3b documenta para amex.
    //
    // EL JUEZ NO ES ESTA TABLA, ES EL CUADRE. Si un ancla falta, la suma no da contra
    // `TOTAL DE CARGOS`/`TOTAL DE ABONOS` y el estado sale con descuadre tipificado. Por eso
    // la tabla puede ser corta sin ser optimista: no se le pide que acierte, se le pide que
    // no mienta callada.
    composicionMovimientos: [
      { clase: "pago/credito", ancla: /pago por transferencia|(^| )su pago|pago recibido|bonificacion|(^| )abono/, accion: "incluir", firma: 1 },
      { clase: "transaccion-comun", ancla: null, accion: "incluir", firma: -1 },
    ],
  },
};

export function perfilesDisponibles() {
  return Object.keys(PERFILES);
}

/**
 * Páginas → movimientos canónicos del ledger.
 *
 * INVARIANTE DE CONTEO (espeja `ingesta-adaptador`): toda fila candidata cae en
 * `filas` o en `omitidas`, y el total reconcilia. Si no reconcilia ⇒ ok:false.
 * Un fix parcial fallaría ABIERTO (ingiere fragmentos y reporta éxito), peor que rechazar.
 *
 * @returns {{ok, filas, errores, omitidas, perdidas, fueraDelDetalle, meta}} — `filas` lleva
 *   descripcion/monto hacia el ledger gitignored; el CLI JAMÁS los imprime.
 *
 * `fueraDelDetalle` (§D1) es la otra HERMANA de `omitidas`, para la clase de descarte
 * `fuera-del-detalle-cuadrable`: el renglón que el documento imprime DESPUÉS del pie que cierra
 * su tabla, y que el pie por tanto no totaliza. Acotar el alcance hacía cuadrar el mes pero TIRABA
 * el renglón; acá se conserva entero y SIN CLASIFICAR (ver `fuera-del-detalle.mjs`). Viaja hacia
 * el ledger, igual que `filas`, y NO hacia stdout.
 *
 * `perdidas` (§DL-R) es la HERMANA de `omitidas` para UNA sola clase de descarte:
 * `importe-no-parseable`. `omitidas` conserva su forma EXACTA —fila + motivo, leak-safe, es lo
 * que se imprime— y `perdidas` lleva lo que de esa fila SÍ se leyó: su fecha, su descripción, su
 * banda y su saldo corrido. Hasta hoy esos cuatro se calculaban y se TIRABAN una línea después,
 * y con ellos se iba la única forma de reinstalar la fila sin inventarla. Viaja hacia el ledger,
 * igual que `filas`, y NO hacia stdout: la LEAK RULE de la cabecera sigue intacta.
 */
export function extraerMovimientos(paginas, { periodo, perfil = PERFILES.generico, mesInicio, corte } = {}) {
  // FAIL-CLOSED — un perfil sin silueta de fila calibrada (hoy: `santander-débito`) NO
  // captura nada. Sin este guard había DOS finales posibles y los dos malos: si
  // `esMovimiento` es null, un TypeError crudo a mitad del recorrido; si alguien lo
  // "arreglara" con un `() => false`, CERO filas capturadas, conteo consistente y
  // exit 0 — el instrumento mintiendo en la dirección que tranquiliza. Se rechaza
  // NOMBRADO, antes de tocar una sola página.
  if (typeof perfil.esMovimiento !== "function") {
    return {
      ok: false,
      filas: [],
      errores: [`perfil-sin-lector-de-movimientos: '${perfil.id}' no declara una silueta de fila calibrada`],
      omitidas: [],
      perdidas: [],
      fueraDelDetalle: [],
      meta: { perfil: perfil.id, paginas: paginas.length, filas_visuales: 0, candidatas: 0, conteo_consistente: false, cruces_de_mes: 0 },
    };
  }
  const meta = {
    perfil: perfil.id,
    paginas: paginas.length,
    filas_visuales: 0,
    candidatas: 0,
    // SPEC-F2§B3b — `conteo_consistente` (ex `reconciliado`): invariante de FONTANERÍA (toda
    // candidata cae en incluida/excluida/omitida), NO semántico. Se renombró porque el nombre
    // viejo afirmaba más que su medición: probó convivir con sobre-captura sin quejarse.
    conteo_consistente: false,
    cruces_de_mes: 0,
  };
  // CALIBRACIÓN POR DOCUMENTO (hook opcional; hoy sólo `santander-débito`). Corre UNA vez,
  // antes de la primera fila, y su resultado viaja a los lectores de fila. Existe porque hay
  // hechos que son del DOCUMENTO y no de la fila —dónde caen las columnas— y leerlos de una
  // constante los congelaría: sería la medición de hoy disfrazada de regla.
  // FAIL-CLOSED: si la calibración no sale, se rechaza NOMBRADO antes de tocar una página.
  // Un lector que sigue sin saber dónde está la columna del retiro no lee "un poco peor":
  // lee todo con el signo equivocado, en silencio.
  let ctx = null;
  if (typeof perfil.calibrar === "function") {
    const cal = perfil.calibrar(paginas);
    if (!cal || cal.ok !== true) {
      return {
        ok: false,
        filas: [],
        errores: [{ fila: 0, motivo: cal?.motivo || "calibracion-de-perfil-fallida" }],
        omitidas: [],
        perdidas: [],
        fueraDelDetalle: [],
        meta: { perfil: perfil.id, paginas: paginas.length, filas_visuales: 0, candidatas: 0, conteo_consistente: false, cruces_de_mes: 0 },
      };
    }
    ctx = cal;
  }
  const errores = [];
  const omitidas = [];
  // §DL-R — lo que se leyó de una fila que se descartó por `importe-no-parseable`. NO es una
  // segunda `omitidas`: es la MITAD DE LA FILA QUE SÍ SE LEYÓ, que hasta hoy se tiraba.
  const perdidasCrudas = [];
  const crudas = [];
  const creditosSinDia = []; // SPEC-F2§B8 — créditos sin día rescatados fuera del camino esMovimiento
  // Hooks por perfil (defaults = comportamiento genérico/amex intacto). El perfil `bbva` los usa
  // para leer la fila a su manera (fecha explícita, signo separado, descripción entre fechas).
  // Los lectores reciben `(tokens, palabras, ctx)`. Los perfiles viejos declaran `(tokens)` y
  // JS ignora los argumentos de más: bbva/amex/generico no cambian de comportamiento.
  const leerFecha = typeof perfil.leerFecha === "function" ? perfil.leerFecha : null;
  const leerCentavos = typeof perfil.leerCentavos === "function" ? perfil.leerCentavos : null;
  const leerDescripcion = typeof perfil.leerDescripcion === "function" ? perfil.leerDescripcion : null;
  const leerSaldo = typeof perfil.leerSaldo === "function" ? perfil.leerSaldo : null;
  const leerImportePerdido = typeof perfil.leerImportePerdido === "function" ? perfil.leerImportePerdido : null;

  // ALCANCE DEL DETALLE (hook opcional; hoy sólo `santander-crédito`). Hay documentos en los
  // que el pie de totales NO cierra el archivo: cierra UNA SECCIÓN, y después viene otra con
  // filas de la misma forma que ese pie NO totaliza. Capturarlas todas no da "un poco de más":
  // rompe el CUADRE, que es el único juez que caza un dígito mal leído — y lo rompe en la
  // dirección que parece un error de lectura, mandando a curar lo que no está roto.
  // El límite lo DECLARA el documento (dónde imprimió su pie), no una constante.
  // Las filas de más NO desaparecen: se cuentan como candidatas y se OMITEN CON MOTIVO.
  const limite = typeof perfil.limiteDeDetalle === "function" ? perfil.limiteDeDetalle(paginas) : null;
  const fueraDeAlcance = (pagina, idx) => limite != null
    && (pagina > limite.pagina || (pagina === limite.pagina && idx >= limite.fila));
  // EL DETALLE TAMBIÉN EMPIEZA EN ALGÚN LADO (hook opcional; hoy sólo `hsbc`). Hermano exacto
  // de `limiteDeDetalle` y por el mismo motivo, del otro lado: hay documentos donde ARRIBA del
  // encabezado del desglose hay filas de la MISMA forma (fecha al frente, un importe) que el
  // pie tampoco totaliza. Sin este borde entrarían al cuadre y lo romperían por sobre-captura,
  // que es la dirección que parece daño de lectura.
  //
  // NO van al cajón de §D1, y es una frontera de ALCANCE, no un olvido: el cajón modela «lo que
  // el banco imprime DESPUÉS de cerrar su tabla» —con su título y sus columnas propias, que es
  // lo único que puede clasificarlo— y una fila de ARRIBA no es eso. Se OMITE con su motivo,
  // que dice exactamente lo que pasó.
  const inicio = typeof perfil.inicioDeDetalle === "function" ? perfil.inicioDeDetalle(paginas) : null;
  const antesDelAlcance = (pagina, idx) => inicio != null
    && (pagina < inicio.pagina || (pagina === inicio.pagina && idx <= inicio.fila));
  // EL CAJÓN APARTE. Hermana de `omitidas` (que conserva su forma EXACTA: fila + motivo,
  // leak-safe, es lo que se imprime) y con la misma relación que `perdidas` tiene con ella:
  // lleva lo que de esa fila SÍ se leyó. Omitir con motivo dice QUE había un renglón; el cajón
  // dice CUÁL. Viaja hacia el ledger, igual que `filas`, y NUNCA hacia stdout.
  // ACÁ NO SE CLASIFICA NADA: lo único que se hace es LEER lo que el documento declaró —el
  // título de la sección y los nombres de sus columnas— y pasárselo al juez
  // (`fuera-del-detalle.mjs`). Quien decide qué es el renglón es el documento, no este bucle.
  const fueraDelDetalle = [];

  // EL RENGLÓN IMPRESO VS. LA BANDA DE TINTA (hook opcional; hoy `santander-débito` y, con otra
  // regla y su propia medición, `santander-crédito` — §B11-PARTIDA).
  // Ver `reunirFilaPartida`: una fila de alto no uniforme se parte en bandas y NINGUNA mitad
  // sobrevive al predicado, así que el renglón se perdía sin caer en `omitidas` ni `perdidas`.
  // Se consulta SÓLO cuando `esMovimiento` ya dijo NO, así que no puede tocar una fila que hoy
  // se captura: la reparación únicamente convierte un no-candidato en candidato.
  const reunirPartidas = typeof perfil.reunirPartidas === "function" ? perfil.reunirPartidas.bind(perfil) : null;
  // EL INSTRUMENTO, y es parte del arreglo: `reunidas_hacia` dice en qué DIRECCIÓN estaba la pieza
  // que faltaba. Sin ese número, un documento que vuelve con cero reuniones no distingue "no tiene
  // filas partidas" de "las tiene y mi barrido mira para el lado equivocado" — que es exactamente
  // la ambigüedad que costó una iteración entera (recibo 0214 §red, segunda medición).
  if (reunirPartidas) {
    meta.filas_reunidas = 0;
    meta.filas_partidas_sin_reunir = 0;
    meta.reunidas_hacia = { abajo: 0, arriba: 0 };
  }
  // EL BORDE DE LA TABLA PEGADO AL IMPORTE (hook opcional; hoy sólo `santander-crédito`). Ver
  // `cierreSobreRaya`: la raya vertical que la capa vectorial declara, leída como un glifo al final
  // del importe, deja la fila fuera sin rastro. Misma garantía que la reunión: sólo se consulta lo
  // que el predicado ya rechazó, así que no puede tocar una fila que hoy se captura. Y se CUENTA
  // (`cierres_sobre_raya`): una reparación que no se dice es indistinguible de una lectura limpia.
  const repararCierre = typeof perfil.repararCierre === "function" ? perfil.repararCierre.bind(perfil) : null;
  if (repararCierre) meta.cierres_sobre_raya = 0;
  // EL SIGNO QUE EL BANCO IMPRIME EN SU CELDA (hook opcional; hoy sólo `santander-crédito`,
  // SPEC-F2§B11-SIGNO). Se lee de la capa estructural del archivo —los sellos que el productor coloca
  // en la celda de signo de cada renglón—, no del OCR. Acá sólo se LEE y se CUENTA: quien decide qué
  // hace el signo con la clase es la composición (`componer`), con la precedencia que declara.
  // El instrumento viaja siempre que el perfil lo declara: `+`/`-` leídos y, por motivo, los
  // renglones que se quedaron sin signo (que se componen como siempre).
  const leerSigno = typeof perfil.leerSigno === "function" ? perfil.leerSigno.bind(perfil) : null;
  if (leerSigno) meta.signos = { "+": 0, "-": 0, sin_signo: {} };

  paginas.forEach((pg) => {
    const filas = agruparFilas(pg.palabras);
    meta.filas_visuales += filas.length;
    filas.forEach((filaVisual, idx) => {
      let fila = filaVisual;
      let tokens = fila.map((w) => w.texto);
      if (reunirPartidas) {
        // LA GARANTÍA DE NO-REGRESIÓN VIVE UNA SOLA VEZ, dentro de `reunirFilaPartida`: se niega
        // sobre una banda que YA pasa el predicado. NO se repite acá, aunque un `!esMovimiento`
        // en este `if` se leyera más claro: dos copias del mismo guard dejan abierta la pregunta
        // de cuál carga el peso, y la que se quede atrás es la que un día reescribe una fila que
        // hoy se lee bien. Se llama siempre y la función contesta.
        // La PÁGINA viaja en cuarto lugar (aditivo): sus rayas son la evidencia de la reunión de
        // `santander-crédito` (§B11-PARTIDA). `santander-débito` no la lee.
        const r = reunirPartidas(filas, idx, ctx, pg);
        if (r?.ok === true) {
          // El renglón REUNIDO *es* la fila, desde acá hacia abajo: alcance, lectores, banda y
          // ref salen de él igual que de cualquier otra. La `ref` sigue siendo la del ANCLA
          // (`p2:5`), que es donde el renglón empieza en el papel — un localizador nuevo para
          // la misma fila dejaría a `doble-lectura` y a `filas-sospechosas` buscando otra cosa.
          fila = r.palabras;
          tokens = fila.map((w) => w.texto);
          meta.filas_reunidas += 1;
          if (r.hacia in meta.reunidas_hacia) meta.reunidas_hacia[r.hacia] += 1;
        } else if (r?.ok === false) {
          // Se completaba y el perfil la VETÓ. No es candidata (`esMovimiento` dijo NO sobre la
          // banda), así que NO puede ir a `omitidas` sin romper el invariante de conteo — pero
          // tampoco se calla: es un renglón del banco que sigue sin entrar, y el CLI lo dice.
          meta.filas_partidas_sin_reunir += 1;
          if (!meta.motivos_de_fila_partida) meta.motivos_de_fila_partida = {};
          meta.motivos_de_fila_partida[r.motivo] = (meta.motivos_de_fila_partida[r.motivo] || 0) + 1;
        }
      }
      if (repararCierre) {
        // El guard de no-regresión vive UNA vez, dentro de `cierreSobreRaya`; acá no se repite.
        // La `ref` y la banda siguen siendo las de esta fila: sólo cambió el texto de su último
        // token, no dónde está en el papel.
        const c = repararCierre(fila, pg);
        if (c?.ok === true) {
          fila = c.palabras;
          tokens = fila.map((w) => w.texto);
          meta.cierres_sobre_raya += 1;
        }
      }
      if (fueraDeAlcance(pg.numero, idx)) {
        if (perfil.esMovimiento(tokens)) {
          meta.candidatas += 1;
          const ref = `p${pg.numero}:${idx + 1}`;
          omitidas.push({ fila: ref, motivo: "fuera-del-detalle-cuadrable" });
          const ys = fila.map((w) => w.y).filter((y) => Number.isFinite(y));
          // LA SECCIÓN, LEÍDA DEL DOCUMENTO. Se le pasa el documento ENTERO y no las filas de
          // esta página: el título de la sección puede estar impreso del otro lado del salto de
          // página, y una sección cuyo título no se alcanza se lee como una sección que el banco
          // no declaró. El piso de la búsqueda sigue siendo el pie que cerró el detalle —hacia
          // arriba de ahí ya es otra tabla, y un título de allá no habla de ésta—, ahora en sus
          // dos coordenadas, que es lo que permite cruzar sin perder el suelo.
          const seccion = seccionDeLaFila(paginas, pg.numero, idx, limite);
          // LA COLUMNA `MONTO`, cuando el encabezado la declara. Lo que se mide es "¿cae este
          // token bajo la palabra que el banco imprimió como MONTO?" — el nombre es la
          // autoridad, y dónde cae esa palabra lo dice el documento en esta misma corrida.
          const colMonto = seccion ? columnaLlamada(seccion.columnas, NOMBRE_COLUMNA_MONTO) : null;
          fueraDelDetalle.push(capturaFueraDelDetalle({
            ref,
            pagina: pg.numero,
            y0: ys.length ? Math.min(...ys) : null,
            y1: ys.length ? Math.max(...ys) : null,
            tokens,
            // Los importes de la fila, con el vocabulario del extractor y NADA más: el cajón no
            // estrena una segunda definición de qué es un importe. Sin encabezado que declare
            // columnas, sigue sin elegir cuál es "el" de la fila.
            importes: tokens.filter((t) => formaToken(t) === "IMPORTE").map((t) => parseImporteACentavos(t)),
            seccion,
            // `null` (no hay columna que mirar) NO es `[]` (la hay y está vacía): la distinción
            // la usa el juez para no caer a la regla vieja teniendo la respuesta delante.
            montos: colMonto
              ? fila.filter((w) => formaToken(w.texto) === "IMPORTE" && caeEnLaColumna(colMonto, w))
                .map((w) => parseImporteACentavos(w.texto))
              : null,
          }));
        }
        return;
      }
      if (antesDelAlcance(pg.numero, idx)) {
        if (perfil.esMovimiento(tokens)) {
          meta.candidatas += 1;
          omitidas.push({ fila: `p${pg.numero}:${idx + 1}`, motivo: "antes-del-detalle-cuadrable" });
        }
        return;
      }
      if (!perfil.esMovimiento(tokens)) {
        // SPEC-F2§B8 — antes de descartar la fila, rescatar el crédito sin día (amex). El importe
        // está en el INTERIOR y el marcador CR cierra la fila; la firma es +1 (CR = crédito).
        if (perfil.capturaCreditoSinDia && esCreditoSinDia(tokens)) {
          const c = parseImporteACentavos(tokens.find((t) => formaToken(t) === "IMPORTE"));
          if (c !== null) creditosSinDia.push({
            ref: `p${pg.numero}:${idx + 1}`,
            centavos: Math.abs(c),
            descripcion: tokens.filter((t) => formaToken(t) !== "IMPORTE" && !/^cr$/i.test(t)).join(" ").trim(),
          });
        }
        // SPEC-F2§B11-FNL — una fila con forma de movimiento SALVO la fecha, que llegó dañada. Antes
        // se iba por este `return` sin dejar rastro; ahora es una candidata OMITIDA con el motivo que
        // ya existía para «la fecha no se pudo leer». No entra a `crudas`: ni clase, ni suma.
        if (typeof perfil.filaConFechaIlegible === "function" && perfil.filaConFechaIlegible(tokens)) {
          meta.candidatas += 1;
          omitidas.push({ fila: `p${pg.numero}:${idx + 1}`, motivo: "fecha-no-legible" });
        }
        return;
      }
      meta.candidatas += 1;
      const ref = `p${pg.numero}:${idx + 1}`;
      // DÓNDE cae esta fila en la página, para que OTRO lector del MISMO documento pueda
      // volver a encontrarla (`doble-lectura.mjs`). Es la banda vertical de sus palabras, en
      // los mismos puntos que usa todo el resto: no una coordenada nueva, la que ya existía y
      // se estaba tirando. Sin esto, la única forma de emparejar dos lecturas sería por el
      // TEXTO de la fila — y el texto es justamente lo que puede haberse leído mal.
      // Se calcula ACÁ ARRIBA, antes de cualquier descarte, porque la fila PERDIDA también la
      // necesita: es una fila del documento y hay que poder volver a ella.
      const ys = fila.map((w) => w.y).filter((y) => Number.isFinite(y));
      const banda = ys.length ? { y0: Math.min(...ys), y1: Math.max(...ys) } : { y0: null, y1: null };
      // DÓNDE está esta fila en el documento. Cuarto argumento de los lectores, ADITIVO: los
      // perfiles que declaran `(tokens)` o `(tokens, palabras, ctx)` no cambian de
      // comportamiento. Existe porque hay hechos que no están ni en la fila ni en el documento
      // entero sino en la RELACIÓN entre los dos — en hsbc, cuál de los encabezados de sección
      // gobierna esta fila, y con él cuál es su columna de monto.
      const pos = { pagina: pg.numero, fila: idx };
      let fecha = null;
      if (leerFecha) {
        fecha = leerFecha(tokens, fila, ctx, pos);
        if (!fecha) { omitidas.push({ fila: ref, motivo: "fecha-no-legible" }); return; }
      }
      const dia = fecha ? fecha.dia : Number(tokens[0]);
      const centavos = leerCentavos ? leerCentavos(tokens, fila, ctx, pos) : parseImporteACentavos(tokens[tokens.length - 1]);
      const descripcion = leerDescripcion ? leerDescripcion(tokens, fila, ctx, pos) : tokens.slice(1, -1).filter((t) => formaToken(t) !== "IMPORTE").join(" ").trim();
      const saldo = leerSaldo ? leerSaldo(tokens, fila, ctx) : null;
      if (centavos === null) {
        omitidas.push({ fila: ref, motivo: "importe-no-parseable" });
        // §DL-R — LO QUE SE PERDIÓ FUE EL IMPORTE, NO LA FILA. La fecha, la descripción, la
        // banda y —cuando el perfil sabe leerlo— el SALDO CORRIDO ya están leídos, cada uno
        // por su propia columna de píxeles. Tirarlos acá era lo que volvía irreparable un
        // hueco que el documento sabe explicar: `saldo[i] − saldo[i−1]` da el importe que
        // falta, y ESTA fila da todo lo demás. Se conserva CRUDO, sin juzgar todavía si
        // alcanza: quien decide eso es `fila-reconstruida.mjs`, con la cadena delante.
        const importePerdido = leerImportePerdido ? leerImportePerdido(fila, ctx, pos) : null;
        perdidasCrudas.push({
          ref, pagina: pg.numero, ...banda, fecha, descripcion, saldo,
          direccion: importePerdido?.direccion ?? null,
          importe_leido: importePerdido?.texto ?? null,
        });
        return;
      }
      if (descripcion === "") { omitidas.push({ fila: ref, motivo: "descripcion-vacia" }); return; }
      // ancla leak-safe de la fila (para el clasificador de composición, §B3b). Misma normalización
      // que `pdf-anclas.normalizarAncla` (sin acentos, minúsculas, SIN dígitos/$/%): así el día que
      // encabeza la fila no rompe los anclas anclados a inicio (p. ej. `^total`). No se importa de
      // pdf-anclas para no crear ciclo.
      const ancla = normalizarTexto(tokens.join(" ")).replace(/[0-9$%,.:()/-]+/g, " ").replace(/\s+/g, " ").trim();
      let signo = null;
      if (leerSigno) {
        const s = leerSigno(fila, pg);
        signo = s?.signo ?? null;
        if (signo === "+" || signo === "-") meta.signos[signo] += 1;
        else {
          const m = s?.motivo || "sin-motivo";
          meta.signos.sin_signo[m] = (meta.signos.sin_signo[m] || 0) + 1;
        }
      }
      crudas.push({ ref, pagina: pg.numero, ...banda, dia, centavos, descripcion, ancla, fecha, saldo, ...(leerSigno ? { signo } : {}) });
    });
  });

  if (crudas.length === 0) {
    // SPEC-F2§SD2 — «no supe leer ninguna fila» y «el documento declara que no hubo ninguna»
    // salían con el MISMO motivo. El hook (lista cerrada: `santander-débito`) se consulta SÓLO
    // acá, sin filas crudas, así que no puede tocar un mes que tiene filas: lo único que puede
    // hacer es convertir este rechazo en una ingesta de CERO filas cuando el documento lo DECLARA.
    // Su veredicto viaja en `meta.detalle_vacio` en los DOS desenlaces: el éxito con su motivo
    // propio, y la negativa con la suya — que es lo que le dice al capitán por qué no entró.
    if (typeof perfil.detalleDeclaradoVacio === "function") {
      const v = perfil.detalleDeclaradoVacio(paginas, { cols: ctx, limite, omitidas, perdidas: perdidasCrudas, meta });
      meta.detalle_vacio = v.ok
        ? { motivo: v.motivo, encabezado: v.encabezado, pie: v.pie, apertura: v.apertura, bloque_pagina: v.bloque_pagina }
        : { motivo: v.motivo, ...(v.bloque_motivo ? { bloque_motivo: v.bloque_motivo } : {}) };
      if (v.ok) {
        // Sin filas no hay fecha que resolver: se DICE en vez de dejar la clave sin valor.
        meta.regla_de_fecha = "sin-filas";
        // El invariante de fontanería se sigue exigiendo: toda candidata (las del cajón) cae en
        // una omitida, y ninguna queda sin destino.
        meta.conteo_consistente = omitidas.length === meta.candidatas;
        if (meta.conteo_consistente) return { ok: true, filas: [], errores, omitidas, perdidas: [], fueraDelDetalle, meta };
        errores.push({ fila: 0, motivo: "conteo-no-consistente" });
        return { ok: false, filas: [], errores, omitidas, perdidas: [], fueraDelDetalle, meta };
      }
    }
    errores.push({ fila: 0, motivo: "sin-movimientos-reconocidos" });
    return { ok: false, filas: [], errores, omitidas, perdidas: [], fueraDelDetalle, meta };
  }

  // SPEC-F2§B3b — con tabla de composición: clasificar por ancla, excluir con nombre, firmar por
  // clase. Una clase sin regla ⇒ NO-VERIFICABLE (anti-sobreajuste). Sin tabla: firma uniforme.
  let usadas = crudas;
  let firmarPorClase = null;
  const excluidasPorClase = {};
  if (perfil.composicionMovimientos) {
    const comp = componer(crudas, perfil.composicionMovimientos,
      { firmasDeSigno: leerSigno ? perfil.signoEnCelda?.firmas ?? null : null });
    meta.composicion = { porClase: comp.porClase };
    if (!comp.verificable) {
      // SPEC-F2§B11-SIGNO — un signo impreso que contradice el ancla se nombra FILA POR FILA: es
      // la única forma de que el rechazo diga dónde mirar en el papel.
      if (comp.conflictos) for (const ref of comp.conflictos) errores.push({ fila: ref, motivo: comp.motivo });
      else errores.push({ fila: 0, motivo: comp.motivo, clase: comp.claseSinRegla });
      return { ok: false, filas: [], errores, omitidas, perdidas: [], fueraDelDetalle, meta };
    }
    if (leerSigno) {
      meta.signos.decidieron = comp.incluidas.filter((c) => c.por_signo).map((c) => c.ref);
    }
    for (const e of comp.excluidas) excluidasPorClase[e.clase] = (excluidasPorClase[e.clase] || 0) + 1;
    meta.excluidas = comp.excluidas.length;
    meta.excluidas_por_clase = excluidasPorClase;
    usadas = comp.incluidas; // cada una ya trae `monto_centavos` firmado por su clase
    firmarPorClase = true;
  }

  const corteEfectivo = corte ?? perfil.corte;
  let res;
  if (leerFecha) {
    // Fechas explícitas en el documento (bbva): día, mes y año vienen en el token; no hay mes
    // que inferir ni cruce que derivar. El periodo no participa de la fecha.
    res = resolverFechasExplicitas(usadas.map((c) => c.fecha));
    meta.regla_de_fecha = "explicita";
  } else {
    const dias = usadas.map((c) => c.dia);
    // Con día de corte: regla por fila, inmune al seccionado. Sin él: derivación cronológica.
    res = corteEfectivo != null
      ? resolverFechasPorCorte(dias, periodo, corteEfectivo)
      : resolverFechas(dias, periodo, { mesInicio });
    meta.regla_de_fecha = corteEfectivo != null ? `corte=${corteEfectivo}` : "cronologica";
  }
  if (!res.ok) {
    errores.push({ fila: 0, motivo: res.motivo });
    return { ok: false, filas: [], errores, omitidas, perdidas: [], fueraDelDetalle, meta };
  }
  meta.cruces_de_mes = res.cruces;
  if (res.en_mes_anterior != null) meta.en_mes_anterior = res.en_mes_anterior;

  const filas = usadas.map((c, i) => ({
    fecha: res.fechas[i],
    descripcion: c.descripcion,
    // El LOCALIZADOR de la fila en el documento: su referencia (`p2:3`, la misma que usan
    // `omitidas` y los errores) y su banda vertical. Viaja con la fila y NO llega al ledger:
    // `insertTransacciones` lee campos por nombre y `lineHash` también, así que un campo de
    // más no cambia ni una columna ni un hash. Lo consumen `filas-sospechosas` (para nombrar
    // al renglón cuál explica el descuadre) y `doble-lectura` (para ir a buscarla).
    ref: c.ref,
    pagina: c.pagina,
    y0: c.y0,
    y1: c.y1,
    // con composición el signo lo puso la clase; sin ella, la firma uniforme del perfil.
    monto_centavos: firmarPorClase ? c.monto_centavos : c.centavos * perfil.signo,
    // ¿La CLASE de la fila salió de un ANCLA de la tabla de composición, o de su default? Sólo
    // existe con tabla; sin ella la fila no se clasificó (la dirección la dio la columna), y la
    // clave no va. La consume el carril manual para aprender la forma de una dirección mal leída.
    // Como `ref`/`pagina`, NO llega al ledger (`insertTransacciones` y `lineHash` leen por nombre).
    ...(firmarPorClase ? { ancla_de_clase: c.por_ancla === true } : {}),
    moneda: "MXN",
    // El saldo corrido de la fila, cuando el perfil sabe leerlo (`santander-débito`). La
    // columna existe en `transaccion` desde la migración 0001 y hasta hoy nadie la llenaba:
    // ninguna tarjeta imprime saldo por movimiento. Una cuenta de débito sí, y es el dato con
    // el que la cadena del recibo 0088 se vuelve auditable después de la ingesta.
    saldo_centavos: c.saldo ?? null,
    ...(c.clase ? { clase: c.clase } : {}),
  }));

  const excluidasTotal = firmarPorClase ? Object.values(excluidasPorClase).reduce((a, n) => a + n, 0) : 0;
  // El invariante de fontanería se computa sobre el camino esMovimiento (los créditos sin día NO
  // son `candidatas`: se contabilizan aparte, en `meta.creditos_sin_dia`, para no falsearlo).
  meta.conteo_consistente = filas.length + omitidas.length + excluidasTotal === meta.candidatas;
  if (!meta.conteo_consistente) {
    errores.push({ fila: 0, motivo: "conteo-no-consistente" });
    return { ok: false, filas: [], errores, omitidas, perdidas: [], fueraDelDetalle, meta };
  }

  // SPEC-F2§B8 — los créditos sin día se fechan al CORTE del periodo (regla adoptada, recibo 0070:
  // sin DD en ninguna posición ⇒ no hay fecha que leer ni heredar). Su firma es +1 (el marcador CR
  // declara la dirección — caso particular de §B7). GUARD DURO DE FECHA: la fecha se resuelve y
  // VALIDA con el MISMO camino del extractor (resolverFechasPorCorte); si cae fuera del ciclo o el
  // corte es inválido, la fila NO se captura y la alarma §B5 permanece — jamás una fecha inventada
  // calla una alarma.
  let filasCredito = [];
  if (creditosSinDia.length && corteEfectivo != null) {
    const rc = resolverFechasPorCorte([corteEfectivo], periodo, corteEfectivo);
    if (rc.ok) {
      const fechaCorte = rc.fechas[0];
      filasCredito = creditosSinDia.map((c) => ({
        fecha: fechaCorte,
        descripcion: c.descripcion,
        // Un crédito sin día se captura FUERA del camino `esMovimiento`, así que trae su `ref`
        // pero no banda: nunca fue una fila candidata con su renglón medido. `null` es la
        // respuesta honesta — la doble lectura no puede ir a buscar una banda que nadie midió,
        // y `banda-vacia` es mejor que una banda inventada.
        ref: c.ref,
        pagina: parseInt(String(c.ref).replace(/^p(\d+):.*$/, "$1"), 10) || null,
        y0: null,
        y1: null,
        monto_centavos: c.centavos, // +1 (CR = crédito)
        moneda: "MXN",
        saldo_centavos: null,
        clase: "credito-sin-dia",
      }));
    }
  }
  meta.creditos_sin_dia = filasCredito.length;

  // §DL-R — LAS FILAS PERDIDAS, con lo que de ellas SÍ se leyó.
  //
  // LA FECHA SE RESUELVE CON LA MISMA FUNCIÓN QUE LA DE LAS BUENAS, y sólo por el camino
  // EXPLÍCITO. `resolverFechasExplicitas` es por fila y sin estado: el año y el mes vienen en el
  // token, así que resolver una fila de más no puede mover la fecha de ninguna otra. Los otros
  // dos caminos (`resolverFechas` cronológica y `resolverFechasPorCorte`) DERIVAN el mes del
  // ORDEN del conjunto — meter en esa pasada una fila que no participó cambiaría la fecha de las
  // demás, y volver a correrla sólo para la perdida le daría una fecha derivada de un orden en el
  // que no estuvo. Por eso ahí va `null`, y quien la reciba NIEGA por su nombre. No es una
  // carencia a rodear: la única convención que TIENE cadena de saldo (`activo`) es también la que
  // trae la fecha explícita en el renglón, así que el alcance coincide exactamente.
  const perdidas = perdidasCrudas.map((c) => {
    const rf = leerFecha ? resolverFechasExplicitas([c.fecha]) : { ok: false };
    return {
      ref: c.ref,
      pagina: c.pagina,
      y0: c.y0,
      y1: c.y1,
      fecha: rf.ok ? rf.fechas[0] : null,
      descripcion: c.descripcion,
      saldo_centavos: Number.isFinite(c.saldo) ? c.saldo : null,
      direccion: c.direccion,
      importe_leido: c.importe_leido,
      // Con tabla de composición el SIGNO de una fila lo pone su CLASE, y una fila perdida nunca
      // pasó por `componer`. Se declara pendiente en vez de firmarla con el signo de nadie.
      ...(firmarPorClase ? { clase_pendiente: true } : {}),
    };
  });

  return { ok: true, filas: filas.concat(filasCredito), errores, omitidas, perdidas, fueraDelDetalle, meta };
}

/**
 * SPEC-F2§B3d — cuenta los marcadores "CR" (crédito) que el documento imprime, salvo la fila de
 * LEYENDA ("CR = Crédito"). El documento trae su propia bandera de diferimiento; el canario
 * compara este conteo con las filas clasificadas como crédito para que un ancla que deje de
 * matchear no muera en silencio. LEAK-SAFE: sólo un conteo de marcadores.
 */
export function contarMarcadoresCR(paginas) {
  let n = 0;
  for (const pg of paginas) {
    for (const fila of agruparFilas(pg.palabras)) {
      const texto = normalizarTexto(fila.map((w) => w.texto).join(" "));
      if (/cr *credito|abreviacion|significado/.test(texto)) continue; // fila de leyenda, no un movimiento
      for (const w of fila) if (/^cr$/i.test(w.texto)) n++;
    }
  }
  return n;
}

/**
 * Implements: SPEC-F2§B5 — el canario CR aprende a distinguir el marcador HUÉRFANO del crédito
 * NO capturado. El diagnóstico (tmp, leak-safe) probó que el `nCR≠nCred` de §B3d dispara +N
 * TODOS los meses: los marcadores son tokens `CR` DESNUDOS que `agruparFilas` separó de su
 * movimiento adyacente (benignos). Lo que SÍ importa es la fila `CR` con IMPORTE que
 * `esMovimiento` rechazó — un crédito real perdido. Parte los marcadores en tres clases:
 *   · `en_movimiento`      → el CR vive en una fila ya capturada (esMovimiento true). Benigno.
 *   · `credito_no_capturado` → fila CR con ≥1 IMPORTE que esMovimiento NO capturó. LA ALARMA.
 *   · `huerfano`           → token CR desnudo (sin importe), no-movimiento. Marcador visual, benigno.
 * La fila de LEYENDA ("CR = Crédito") no cuenta, igual que contarMarcadoresCR. LEAK-SAFE: conteos.
 *
 * SPEC-F2§B8 — cierra el loop del canario con la captura: si se pasa `esCreditoSinDia`, una fila
 * CR-con-importe que ese predicado reconoce YA está capturada por §B8 ⇒ se cuenta `capturado_sin_dia`
 * (benigna), NO `credito_no_capturado`. Sin el predicado (llamada legacy, p. ej. `generico`) el
 * comportamiento es idéntico al de §B5 — la fila sigue alarmando (preserva §B5.1). El predicado que
 * captura y el que evalúa el canario son EL MISMO (`esCreditoSinDia`): no pueden divergir.
 * @param {Function} esMovimiento     el predicado del perfil (perfil.esMovimiento)
 * @param {Function=} esCreditoSinDiaFn  predicado §B8 (perfil.capturaCreditoSinDia ? esCreditoSinDia : null)
 */
export function clasificarMarcadoresCR(paginas, esMovimiento, esCreditoSinDiaFn = null) {
  let huerfano = 0, credito_no_capturado = 0, en_movimiento = 0, capturado_sin_dia = 0;
  for (const pg of paginas) {
    for (const fila of agruparFilas(pg.palabras)) {
      const tokens = fila.map((w) => w.texto);
      const texto = normalizarTexto(tokens.join(" "));
      if (/cr *credito|abreviacion|significado/.test(texto)) continue; // leyenda
      if (!tokens.some((t) => /^cr$/i.test(t))) continue;
      if (esMovimiento(tokens)) { en_movimiento += 1; continue; }
      if (esCreditoSinDiaFn && esCreditoSinDiaFn(tokens)) { capturado_sin_dia += 1; continue; } // §B8: capturada, benigna
      if (tokens.some((t) => formaToken(t) === "IMPORTE")) credito_no_capturado += 1;
      else huerfano += 1;
    }
  }
  return { total: huerfano + credito_no_capturado + en_movimiento + capturado_sin_dia, huerfano, credito_no_capturado, en_movimiento, capturado_sin_dia };
}

/**
 * Bloque de totales declarado por el propio estado (saldo anterior / cargos / pagos / saldo).
 * Sin etiquetas en el perfil NO se inventa nada: NO-VERIFICABLE explícito, como el D1 de
 * `reconciliar` — `verificable:false` no es un verde.
 */
// Normalización local (sin acentos, minúsculas, espacios colapsados). No se importa de
// pdf-anclas para no crear ciclo (pdf-anclas ya importa de este módulo).
function normalizarTexto(s) {
  return String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * SPEC-F2§B3a — modo TABLA-RESUMEN posicional. El resumen es una tabla horizontal: fila de
 * encabezados + fila de valores. Cada importe de la fila de valores se asigna al campo cuya
 * ETIQUETA de encabezado le queda ALINEADA por posición horizontal (|Δx| ≤ tol) — NO por orden.
 *
 * Regla de mapeo (leak-safe: sólo etiquetas y nombres de campo, jamás un valor):
 *  - la etiqueta de una columna = los tokens de encabezado dentro de `tol` de la x del importe;
 *  - la columna se asigna al ÚNICO campo cuyo regex matchea esa etiqueta; 0 matches ⇒ descartada
 *    (con nombre); >1 match ⇒ ALINEACIÓN AMBIGUA ⇒ NO-VERIFICABLE (jamás un mapeo adivinado).
 *
 * El sabotaje de §B3a (tol enorme ⇒ toda etiqueta matchea todo importe) cae acá: cada columna
 * queda con la etiqueta del encabezado COMPLETO ⇒ matchea >1 campo ⇒ ambigua ⇒ NO-VERIFICABLE,
 * y el fixture de columnas cruzadas deja de dar descuadre.
 * @returns {{verificable, motivo?, columnas?, ...campos}} `columnas` = diagnóstico para el recibo.
 */
export function extraerTotalesTabla(paginas, perfil) {
  const cfg = perfil.tablaResumen;
  for (const pg of paginas) {
    const filas = agruparFilas(pg.palabras);
    const h = filas.findIndex((f) => cfg.header.test(normalizarTexto(f.map((w) => w.texto).join(" "))));
    if (h < 0) continue;
    // tokens de encabezado: la fila que matchea + (headerFilas-1) filas de arriba
    const headerTokens = [];
    for (let k = 0; k < (cfg.headerFilas || 1); k++) {
      const row = filas[h - k];
      if (row) for (const w of row) if (formaToken(w.texto) === "TXT") headerTokens.push(w);
    }
    // fila de valores: la primera fila con ≥ minImportes importes dentro de una ventana bajo el header
    let valores = null;
    for (let i = h + 1; i < Math.min(h + 8, filas.length); i++) {
      const imps = (filas[i] || []).filter((w) => formaToken(w.texto) === "IMPORTE").sort((a, b) => a.x - b.x);
      if (imps.length >= cfg.minImportes) { valores = imps; break; }
    }
    if (!valores) return { verificable: false, motivo: "tabla-sin-fila-de-valores" };

    const columnas = [];
    const encontrados = {};
    for (const imp of valores) {
      const etiqueta = normalizarTexto(
        headerTokens.filter((w) => Math.abs(w.x - imp.x) <= cfg.tol).sort((a, b) => a.x - b.x).map((w) => w.texto).join(" "),
      );
      const matches = cfg.columnas.filter((c) => c.etiqueta.test(etiqueta));
      if (matches.length > 1) {
        return { verificable: false, motivo: "alineacion-ambigua", columnas };
      }
      if (matches.length === 0) { columnas.push({ etiqueta, campo: null, estado: "descartada" }); continue; }
      const col = matches[0];
      columnas.push({ etiqueta, campo: col.campo, nombre: col.nombre, estado: col.campo ? "mapeada" : "descartada" });
      if (col.campo) encontrados[col.campo] = parseImporteACentavos(imp.texto);
    }
    return { verificable: true, columnas, ...encontrados };
  }
  return { verificable: false, motivo: "tabla-sin-encabezados" };
}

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
    // SPEC-F2§D1 — el componente NO-revolvente que BBVA imprime aparte: "saldo cargo a meses".
    // "saldo deudor total" = saldo regular + este componente; sin él la identidad interna
    // (y E1) queda rota (sobra) en todo mes con deuda a meses (recibo 0095 §5). NULL en
    // meses sin deuda a meses: la aserción NO lo persiste y las ecuaciones degradan a la
    // forma revolvente de siempre.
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
  // saldo_a_meses es OPCIONAL (mes sin deuda a meses no lo imprime): se devuelve sólo si se
  // encontró; ausente = null en la aserción, no un total incompleto.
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
    verificable: true, ...encontrados, saldo_a_meses: encontrados.saldo_a_meses ?? null,
    resumen: res.ok ? res : null,
    resumen_motivo: res.ok ? null : res.motivo,
  };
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

/**
 * SPEC-F1§A2 — totales de la CUENTA de débito Santander. El estado imprime su resumen como
 * una ECUACIÓN de cuatro renglones:
 *
 *     SALDO INICIAL  ·  + DEPOSITOS  ·  − RETIROS  ·  = SALDO FINAL
 *
 * y esa ecuación es la que `verificarContraTotales` va a juzgar contra la suma de las filas
 * (`declarado = −cargos + pagos` = −retiros + depósitos, que es exactamente Δ del periodo).
 *
 * POR QUÉ NO SIRVE EL CAMINO same-row DE `etiquetasTotales`, ni el de bbva: la página del
 * resumen es de DOS COLUMNAS y `agruparFilas` las fusiona por banda, así que en una misma
 * fila visual conviven la etiqueta de la izquierda CON SU IMPORTE y la de la derecha con el
 * suyo. Tomar "el último importe de la fila" (camino genérico) o "el primero" (camino bbva)
 * devuelve el importe del vecino. La regla que sí lee lo que el documento dice es POSICIONAL
 * y local: **el primer importe A LA DERECHA de la etiqueta que matcheó**.
 *
 * `saldo final` lleva VETO contra `saldo final del periodo anterior`: es prefijo de la otra
 * etiqueta, y sin el veto el cierre del mes se leería del saldo con que el mes ABRIÓ —
 * un error que además cuadraría con signo cambiado y no se vería.
 */
export function extraerTotalesSantanderDebito(paginas) {
  const loc = localizarTotalesSantanderDebito(paginas);
  if (loc.ok) {
    return {
      verificable: true,
      ...loc.valores,
      // La PROCEDENCIA viaja (misma doctrina que `importe_via` de §D1): `columna` es el camino de
      // siempre y `recompuesto` dice que un importe del bloque hubo que unirlo. Un bloque
      // recompuesto en silencio es una lectura distinta que nadie eligió.
      bloque_via: loc.via,
      ...(loc.recompuestos?.length ? { bloque_recompuestos: loc.recompuestos } : {}),
    };
  }
  return {
    verificable: false,
    motivo: loc.motivo,
    ...(loc.faltantes ? { faltantes: loc.faltantes } : {}),
    ...(loc.ilegibles ? { ilegibles: loc.ilegibles } : {}),
  };
}

/**
 * SPEC-F1§A2 + SPEC-F2§H1 — DÓNDE está el bloque de totales del débito, con sus valores.
 *
 * UNA sola definición de "el bloque es ESTAS cuatro filas", con DOS consumidores: el extractor
 * de totales (que quiere los importes) y la REGIÓN de OCR (que quiere la banda, para leerla con
 * la configuración que la arma). Es la misma razón por la que `bandaDelBloqueHSBC` comparte
 * ancla con `extraerTotalesHSBC`: dos definiciones se separan, y la que se queda atrás manda a
 * leer con la configuración equivocada justo la banda que se quería salvar.
 *
 * @returns {{ok:true, numero:number, renglones:Array, valores:object}
 *          | {ok:false, motivo:string, faltantes?:Array<string>}}
 */
const CLAVES_BLOQUE_DEBITO = {
  // VETO medido, no defensivo por las dudas: la portada imprime también un `SALDO INICIAL
  // DE …` de otro producto, y sin el veto esa etiqueta más larga matchea por prefijo.
  saldo_anterior: { re: /^saldo inicial$/, veto: /^saldo inicial de / },
  pagos: { re: /^depositos$/ },
  cargos: { re: /^retiros$/ },
  // `saldo final` es PREFIJO de `saldo final del periodo anterior` (la apertura del detalle).
  // Sin el veto, el cierre del mes se leería del saldo con que el mes ABRIÓ.
  saldo_cierre: { re: /^saldo final$/, veto: /^saldo final del periodo anterior/ },
};

function localizarTotalesSantanderDebito(paginas) {
  const pgs = paginas || [];
  // PASE 1 — EL DE SIEMPRE, y su salida es idéntica byte por byte: los importes tal como el OCR
  // los entregó. Un estado que hoy forma bloque lo sigue formando por el MISMO camino, con los
  // MISMOS valores, y no se entera de que existe un pase 2.
  const p1 = buscarBloqueDebito(pgs, false);
  if (p1.ok) return { ...p1, via: "columna" };
  // PASE 2 — con los importes PARTIDOS recompuestos (`importePartidoEnTokens`) y con un juez de
  // MÁS: la ECUACIÓN del propio bloque, exigida EXACTA. El ORDEN es la decisión, y es el de
  // §B11-EST/§B11-GEO: la lectura directa GANA y la recomposición ocupa sólo el hueco que deja
  // VACÍO, así que este pase no puede mover un estado que ya formaba bloque — sólo puede añadir
  // uno que no se formaba. Y no aflojó ninguna de las dos condiciones de arriba: la cuádrupla
  // recompuesta tiene que compartir página Y columna igual que cualquier otra (el borde DERECHO
  // del número no se mueve porque el OCR lo haya cortado por dentro).
  const p2 = buscarBloqueDebito(pgs, true);
  if (p2.ok) return { ...p2, via: "recompuesto" };
  // CUATRO fracasos distintos, CUATRO motivos distintos — y ninguno afirma más de lo que se
  // midió. Con un solo motivo, "el OCR se comió el renglón del cierre", "el importe del cierre
  // está impreso y no se pudo leer" y "las cuatro etiquetas están pero no forman un bloque" se
  // leían igual, y son cosas distintas: las dos primeras son daño de LECTURA y la tercera es el
  // guard haciendo su trabajo. El orden va de lo más específico a lo más genérico.
  //
  // El pase 2 es el que manda en el diagnóstico porque es el más completo: una etiqueta cuyo
  // importe se pudo RECOMPONER no es una etiqueta que falte, y decir `totales-incompletos` sobre
  // ella sería afirmar una ausencia que no hay.
  if (p2.sinEcuacion) {
    // Llegó hasta el final: cuatro importes, misma página, misma columna, uno de ellos unido — y
    // la ecuación del propio documento dice que ésos cuatro NO son un bloque. La recomposición se
    // RECHAZA, no se acepta con un residuo: no hay tolerancia que negociar acá.
    return { ok: false, motivo: "bloque-recompuesto-sin-ecuacion" };
  }
  if (p2.ilegibles.size) {
    // La etiqueta ESTÁ, a su derecha hay dígitos, y ninguno se pudo leer como importe ni uniendo
    // los pedazos. Es el otro daño que el recibo 0113 §5 midió (`- RETIROS` ilegible), y NO se
    // puede curar leyendo mejor de este lado: el documento no dice qué dígito era.
    return { ok: false, motivo: "importe-del-bloque-ilegible", ilegibles: [...p2.ilegibles].sort() };
  }
  if (p2.vistas.size < Object.keys(CLAVES_BLOQUE_DEBITO).length) {
    // Una etiqueta no apareció en NINGUNA página: falta, y se dice cuál.
    return { ok: false, motivo: "totales-incompletos", faltantes: Object.keys(CLAVES_BLOQUE_DEBITO).filter((k) => !p2.vistas.has(k)) };
  }
  // Las cuatro existen en el documento pero no hay UNA página que las traiga juntas y en la
  // misma columna. El motivo no distingue "no están en la misma página" de "no están
  // alineadas" A PROPÓSITO: operativamente son lo mismo —no se pudo identificar UN bloque— y
  // ponerle nombre a la sub-causa afirmaría un diagnóstico que no se hizo.
  return { ok: false, motivo: "bloque-de-totales-no-formado" };
}

/**
 * SPEC-F1§A2 — UN pase del localizador del bloque del débito. Con `recomponer` en false es el
 * lector de siempre; en true admite además los importes que el OCR PARTIÓ y exige la ECUACIÓN.
 *
 * UN BLOQUE VIVE EN UNA PÁGINA, y los cuatro renglones comparten su columna derecha. Las dos
 * condiciones son necesarias, y no son celo: MEDIDO sobre los estados reales, un mismo archivo
 * trae VARIOS bloques —la portada resume más de un producto, y cada sección de detalle abre con
 * el suyo— y sus valores NO coinciden. Juntando "el primer DEPOSITOS que aparezca" con "el primer
 * SALDO FINAL que aparezca" se arma una cuádrupla que no existe en ningún lado del documento; y
 * ese saldo de cierre no se queda en el cuadre: es el que `persistirAsercionDeIngesta` guarda como
 * el saldo del mes. Un saldo ajeno, afirmado como propio, sin error y con exit 0. La regla
 * posicional es la misma que ya usa amex (§B3a).
 *
 * @returns {{ok:true, numero, renglones, valores, recompuestos:Array<string>}
 *          | {ok:false, vistas:Set<string>, ilegibles:Set<string>, sinEcuacion:boolean}}
 */
function buscarBloqueDebito(paginas, recomponer) {
  const CLAVES = CLAVES_BLOQUE_DEBITO;
  const vistas = new Set();
  const ilegibles = new Set();
  let sinEcuacion = false;
  for (const pg of paginas) {
    const cand = Object.fromEntries(Object.keys(CLAVES).map((k) => [k, []]));
    for (const fila of agruparFilas(pg.palabras)) {
      for (const [clave, { re, veto }] of Object.entries(CLAVES)) {
        const v = importeTrasEtiqueta(fila, re, veto, null, recomponer);
        if (v !== null) { cand[clave].push({ ...v, fila }); vistas.add(clave); continue; }
        // No se leyó importe para esta etiqueta en esta fila. Si a su derecha HAY dígitos, el
        // documento sí imprimió algo ahí: es una lectura ilegible, no una ausencia. La distinción
        // es la misma que `ciego`/`vacia` en `cobertura-declarada.mjs`.
        if (recomponer && etiquetaConImporteIlegible(fila, re, veto)) ilegibles.add(clave);
      }
    }
    const al = (a, b) => Math.abs(a.x - b.x) <= TOL_COLUMNA_TOTALES;
    for (const a of cand.saldo_anterior) for (const p of cand.pagos) for (const c of cand.cargos) for (const s of cand.saldo_cierre) {
      if (!(al(a, p) && al(p, c) && al(c, s))) continue;
      const valores = { saldo_anterior: a.v, pagos: p.v, cargos: c.v, saldo_cierre: s.v };
      const recompuestos = Object.entries({ saldo_anterior: a, pagos: p, cargos: c, saldo_cierre: s })
        .filter(([, w]) => w.recompuesto).map(([k]) => k);
      if (recomponer) {
        // Una cuádrupla sin una sola pieza recompuesta ya la habría encontrado el pase 1 (los
        // candidatos de este pase sólo difieren donde la recomposición entró). Se afirma en vez
        // de suponerse: si algún día dejara de ser cierto, el pase 2 estaría re-decidiendo lo
        // que el pase 1 ya decidió, y por otro camino.
        if (!recompuestos.length) continue;
        // EL DOCUMENTO CORROBORA SU PROPIA RECOMPOSICIÓN. La ecuación de la convención `activo`
        // (`inicial + depósitos − retiros = final`) sale de `ECUACIONES`, no se escribe acá, y se
        // exige EXACTA: 0 centavos, sin leer `tolerancia_centavos` de ningún perfil. Es el mismo
        // canje que §H1 hace con la ecuación del bloque CONDUSEF — sin él, un pedazo unido de
        // cualquier manera entraría como el importe del renglón.
        if (ECUACIONES.activo.residuo(valores) !== 0) { sinEcuacion = true; continue; }
      }
      return { ok: true, numero: pg.numero, renglones: [a.fila, p.fila, c.fila, s.fila], valores, recompuestos };
    }
  }
  return { ok: false, vistas, ilegibles, sinEcuacion };
}

/**
 * ¿La etiqueta matcheó, a su derecha hay DÍGITOS, y ninguno se pudo leer como importe? Se llama
 * sólo cuando `importeTrasEtiqueta` (con recomposición) ya devolvió null, así que el "no se pudo
 * leer" no se re-juzga acá: lo único que esta función agrega es que había algo impreso.
 */
function etiquetaConImporteIlegible(fila, re, veto = null) {
  for (const desde of trasLaEtiqueta(fila, re, veto)) {
    if (fila.slice(desde).some((w) => /\d/.test(w.texto))) return true;
  }
  return false;
}

/**
 * SPEC-F1§A2 + SPEC-F2§H1 — DÓNDE vive el bloque de totales del débito, para que esa banda se
 * lea con la configuración de OCR que lo arma y el resto de la página con la que lee el detalle.
 *
 * La banda se DERIVA del documento (las cuatro filas que `localizarTotalesSantanderDebito`
 * identificó), nunca de una `y` fija: una `y` escrita sería la medición de hoy disfrazada de
 * regla, y el bloque no cae en la misma altura en dos meses.
 *
 * Si el bloque NO forma en esta lectura, no hay banda: la región no aporta, queda el fondo, y
 * `extraerTotalesSantanderDebito` rechaza con SU nombre. No hay degradación silenciosa acá
 * porque no hay éxito silencioso.
 *
 * @param {Array} paginas  páginas leídas con la configuración que ARMA el bloque
 * @returns {Array<{numero:number, y0:number, y1:number}>}  vacío si el bloque no forma
 */
export function bandaDelBloqueSantanderDebito(paginas, margen = MARGEN_BANDA_BLOQUE) {
  const loc = localizarTotalesSantanderDebito(paginas || []);
  if (!loc.ok) return [];
  const b = bandaDeFilas(loc.renglones, margen);
  return b ? [{ numero: loc.numero, ...b }] : [];
}

// ─── SPEC-F2§SD2 — el mes en que la CUENTA no se movió, DECLARADO por el documento ─────
// `extraerMovimientos` rechaza un estado sin filas (`sin-movimientos-reconocidos`) porque no puede
// distinguir «no supe leer ninguna fila» de «el documento dice que no hubo ninguna»: un cuadre de
// CERO filas cierra vacuamente, y aceptarlo a ciegas metería al ledger cualquier lectura que se
// comió el detalle entero. Eso sigue siendo cierto para TODOS los perfiles salvo éste, y sólo
// cuando el documento lo DECLARA por dos caminos independientes — la TABLA y el BLOQUE — que
// además tienen que estar LIGADOS entre sí (informe `finanzas-corriente-2026-03-sin-movimientos`
// §6.3, decisión del capitán 2026-10-04).
//
// ESTO NO LEE NADA NUEVO: la tabla la encuentran `columnasSantanderDebito` y
// `limiteDetalleSantanderDebito` (las MISMAS que calibran y cierran el detalle), el bloque lo
// encuentra `localizarTotalesSantanderDebito` (el MISMO de `extraerTotales`) y la ecuación sale de
// `ECUACIONES`. Lo único propio es la APERTURA de la tabla, que nadie leía y que es lo que ata el
// bloque a ESTA tabla y no a la de otro producto del mismo estado.

/** El motivo propio del éxito: «se miró, y el documento dice cero». */
export const DETALLE_DECLARADO_VACIO = "detalle-declarado-vacio";

// Una glosa por desenlace — el del éxito y cada negativa. Un kebab suelto enseña a ignorar la
// línea, y acá la línea es la que separa «no se pudo leer» de «no hubo nada que leer».
const GLOSAS_DETALLE_VACIO = {
  [DETALLE_DECLARADO_VACIO]: "la tabla de la cuenta viene SIN renglones (su encabezado va seguido de su pie TOTAL, que imprime cero en DEPÓSITO y en RETIRO) y el bloque de la cuenta cierra en cero, ligado a la apertura de esa tabla. Se MIRÓ y el documento dice cero: no es que no se haya leído",
  "candidata-sin-leer": "hubo un renglón con forma de movimiento que se omitió (no al cajón) o se perdió por su importe: un mes con un movimiento sin leer no está vacío",
  "fila-partida-sin-reunir": "un renglón abre un movimiento con su fecha y no se pudo completar: no se puede afirmar que no hubo movimientos",
  "pie-no-hallado": "la tabla que calibró las columnas no tiene un pie TOTAL que la cierre",
  "renglones-entre-encabezado-y-pie": "entre el encabezado de la tabla y su pie hay renglones: la tabla no está vacía, aunque ninguno se haya podido leer como movimiento",
  "encabezado-con-importe": "el renglón del encabezado trae un importe pegado: no es un encabezado limpio",
  "pie-no-declara-cero": "el pie de la tabla no imprime exactamente dos importes en cero, uno bajo DEPÓSITO y otro bajo RETIRO",
  "bloque-no-verificable": "el bloque de totales de la cuenta no se pudo leer en esta lectura: sin él no hay segunda declaración que confirme la tabla",
  "bloque-no-es-el-primero": "el bloque que se formó NO es el primero que imprime el documento: el de la cuenta está antes y no se leyó, y el elegido es el de otro producto",
  "bloque-con-movimiento": "el bloque declara depósitos o retiros distintos de cero: la cuenta SÍ se movió",
  "bloque-sin-ecuacion": "la ecuación del propio bloque (inicial + depósitos − retiros = final) no cierra exacta: algún importe del bloque está mal leído",
  "apertura-no-hallada": "no se encontró la apertura de la tabla (`saldo final del periodo anterior`) arriba de su encabezado: no hay contra qué ligar el bloque",
  "bloque-no-ligado-a-la-tabla": "el saldo inicial del bloque no es la apertura de la tabla: el bloque no es el de esta tabla, o uno de los dos se leyó mal",
};

/** La glosa de un desenlace del reconocedor, o `null` si el motivo no es suyo. */
export function glosaDeDetalleVacio(motivo) {
  return GLOSAS_DETALLE_VACIO[motivo] ?? null;
}

// La apertura de la tabla. Su importe es el saldo con que la tabla ABRE el periodo; no lleva veto
// porque es la etiqueta más larga de su familia (`saldo final` es prefijo suyo, no al revés).
const RE_APERTURA_DE_TABLA = /^saldo final del periodo anterior$/;

/** ¿La fila es el pie de una tabla del débito (abre con `TOTAL` y trae importe)? UNA definición: la usan `limiteDetalleSantanderDebito`, el reconocedor del detalle vacío y el sondeo de transferencias. */
export function esRenglonDePie(fila) {
  return normalizarTexto(fila[0]?.texto ?? "") === "total" && fila.some((w) => formaToken(w.texto) === "IMPORTE");
}

/**
 * ¿El documento DECLARA que la cuenta no tuvo movimientos en el periodo? Hook `detalleDeclaradoVacio`
 * de `santander-débito`, y `extraerMovimientos` lo consulta SÓLO cuando no quedó ninguna fila
 * cruda: así lo único que puede hacer es convertir un rechazo en una ingesta de cero filas, jamás
 * tocar un mes que tiene filas.
 *
 * Todas las condiciones son NECESARIAS, y cada negativa tiene su motivo (orden: de lo que el
 * extractor ya sabe, a la tabla, al bloque, a la ligadura):
 *   · ni una candidata omitida fuera del cajón, ni una perdida, ni un renglón partido sin reunir;
 *   · la TABLA: el encabezado que calibró las columnas va seguido INMEDIATAMENTE de su pie (cero
 *     renglones entre los dos, sean candidatos o no), el encabezado no trae importes, y el pie
 *     trae EXACTAMENTE dos importes en cero, uno bajo DEPÓSITO y otro bajo RETIRO;
 *   · el BLOQUE: verificable, el PRIMERO que el documento imprime (ninguna página anterior trae una
 *     etiqueta del bloque con algo impreso a su derecha), depósitos y retiros en cero, y su
 *     ECUACIÓN exacta — que el pase 1 del localizador no exige;
 *   · la LIGADURA: el saldo inicial del bloque es, al centavo, la apertura de la tabla.
 * Las dos últimas cazan las dos lecturas malas MEDIDAS sobre el estado real: Vision toma el bloque
 * de OTRO producto, y tesseract a 600 dpi lee mal un saldo del bloque de la cuenta.
 *
 * PURA y leak-safe: devuelve motivos en kebab y refs de maquetación (`p2:7`), jamás un importe.
 *
 * @param {Array} paginas
 * @param {{cols:object, limite:{pagina:number, fila:number}|null, omitidas:Array, perdidas:Array, meta:object}} ctx
 * @returns {{ok:true, motivo:string, encabezado:string, pie:string, apertura:string, bloque_pagina:number}
 *          | {ok:false, motivo:string, bloque_motivo?:string}}
 */
export function detalleDeclaradoVacioSantanderDebito(paginas, { cols, limite, omitidas = [], perdidas = [], meta = {} } = {}) {
  const ref = (pagina, fila) => `p${pagina}:${fila + 1}`;
  // LO QUE EL EXTRACTOR YA SABE. El cajón (`fuera-del-detalle-cuadrable`) es lo único que puede
  // haberse omitido: es lo que el documento imprime DESPUÉS de cerrar la tabla de la cuenta.
  if (omitidas.some((o) => o.motivo !== "fuera-del-detalle-cuadrable") || perdidas.length) {
    return { ok: false, motivo: "candidata-sin-leer" };
  }
  if ((meta.filas_partidas_sin_reunir ?? 0) > 0) return { ok: false, motivo: "fila-partida-sin-reunir" };

  // LA TABLA. El pie es el que `limiteDeDetalle` ya halló después de ESE encabezado: una etiqueta,
  // dos preguntas. Adyacencia por ÍNDICE de renglón visual: un renglón de en medio, aunque no sea
  // candidato (una fecha que el OCR dañó), es un renglón que la tabla no declara vacío.
  if (!cols?.ok || !limite) return { ok: false, motivo: "pie-no-hallado" };
  if (limite.pagina !== cols.pagina || limite.fila !== cols.fila + 1) {
    return { ok: false, motivo: "renglones-entre-encabezado-y-pie" };
  }
  const filasTabla = agruparFilas(paginas.find((p) => p.numero === cols.pagina).palabras);
  const encabezado = filasTabla[cols.fila];
  if (encabezado.some((w) => formaToken(w.texto) === "IMPORTE")) return { ok: false, motivo: "encabezado-con-importe" };
  const importesPie = filasTabla[limite.fila].filter((w) => formaToken(w.texto) === "IMPORTE");
  // Las columnas de sus importes, ordenadas, tienen que ser EXACTAMENTE `deposito,retiro`: eso ya
  // dice «dos importes, uno en cada lado» (uno solo, tres, o dos en el mismo lado no lo cumplen).
  const columnasPie = importesPie.map((w) => columnaDeImporte(w.x2, cols)).sort();
  if (columnasPie.join(",") !== "deposito,retiro"
      || importesPie.some((w) => parseImporteACentavos(w.texto) !== 0)) {
    return { ok: false, motivo: "pie-no-declara-cero" };
  }

  // EL BLOQUE. El MISMO localizador que alimenta `extraerTotales`: si acá se eligiera otro, el
  // reconocedor aprobaría un bloque y la aserción persistiría el de al lado.
  const loc = localizarTotalesSantanderDebito(paginas);
  if (!loc.ok) return { ok: false, motivo: "bloque-no-verificable", bloque_motivo: loc.motivo };
  // EL PRIMERO. La cuenta imprime su bloque antes que los otros productos; si ANTES del elegido
  // —en una página anterior o arriba de él en su MISMA página, porque la portada resume varios
  // productos— hay una etiqueta del bloque con algo impreso a su derecha, el de la cuenta estaba
  // ahí y no formó — y el elegido es el de otro producto. En su página se lee hasta el primer
  // renglón que pertenece al bloque elegido (las filas salen ordenadas de arriba abajo), así que
  // sus propios renglones no cuentan. Se miran las etiquetas con sus VETOS, igual que el
  // localizador, para que los señuelos de prefijo no cuenten.
  const delBloque = new Set(loc.renglones.flat());
  for (const pg of paginas) {
    if (pg.numero > loc.numero) continue;
    for (const fila of agruparFilas(pg.palabras)) {
      if (pg.numero === loc.numero && fila.some((w) => delBloque.has(w))) break;
      for (const { re, veto } of Object.values(CLAVES_BLOQUE_DEBITO)) {
        if (importeTrasEtiqueta(fila, re, veto) !== null || etiquetaConImporteIlegible(fila, re, veto)) {
          return { ok: false, motivo: "bloque-no-es-el-primero" };
        }
      }
    }
  }
  const v = loc.valores;
  if (v.pagos !== 0 || v.cargos !== 0) return { ok: false, motivo: "bloque-con-movimiento" };
  if (ECUACIONES.activo.residuo(v) !== 0) return { ok: false, motivo: "bloque-sin-ecuacion" };

  // LA LIGADURA. La apertura vive ARRIBA del encabezado, en su misma página: se busca subiendo y
  // se para en el primer renglón de pie — lo que está más arriba lo cerró otro `TOTAL` y ya no
  // habla de esta tabla. (Otro encabezado de columnas no puede haber arriba: el que calibra es,
  // por construcción, el primero del documento.)
  let apertura = null;
  for (let i = cols.fila - 1; i >= 0 && apertura === null; i--) {
    const fila = filasTabla[i];
    if (esRenglonDePie(fila)) break;
    const imp = importeTrasEtiqueta(fila, RE_APERTURA_DE_TABLA);
    if (imp !== null) apertura = { fila: i, v: imp.v };
  }
  if (apertura === null) return { ok: false, motivo: "apertura-no-hallada" };
  if (apertura.v !== v.saldo_anterior) return { ok: false, motivo: "bloque-no-ligado-a-la-tabla" };

  return {
    ok: true,
    motivo: DETALLE_DECLARADO_VACIO,
    encabezado: ref(cols.pagina, cols.fila),
    pie: ref(limite.pagina, limite.fila),
    apertura: ref(cols.pagina, apertura.fila),
    bloque_pagina: loc.numero,
  };
}

/**
 * SPEC-F2§B11 + SPEC-F2§H1 — DÓNDE viven los DOS bloques de la tarjeta de crédito.
 *
 * Son dos y se declaran los dos: el RESUMEN alimenta la ASERCIÓN DE SALDO y el PIE alimenta el
 * CUADRE, y perder cualquiera de los dos deja al documento sin uno de sus dos jueces. MEDIDO
 * sobre los 17 estados: el resumen cae en la página 2 y el pie en la 4 o la 5 — nunca la misma
 * página, así que las dos bandas no pueden solaparse y no hace falta fusionarlas. Si un día
 * cayeran juntas y se tocaran, `combinarPorRegion` rechaza `regiones-solapadas`: fail-closed y
 * con su nombre, que es la respuesta correcta hasta que alguien lo MIDA.
 *
 * CALIBRADA PERO NO CABLEADA — `PERFILES["santander-crédito"]` NO declara `lecturaOcr`, y el
 * porqué (con los números) está escrito en el perfil. Vive acá exportada y con contrato
 * ejecutable, como `esMovimientoHSBC`: el día que la LECTURA del detalle esté a la altura,
 * cablearla es una línea y no una recalibración.
 *
 * DOS BANDAS O NINGUNA, y eso es ESTRUCTURAL, no un guard: `localizarTotalesSantanderCredito` es
 * todo-o-nada — cuando le falta un bloque no devuelve el que sí encontró. Media banda leería
 * media página con la otra configuración y dejaría el resultado a mitad de camino entre las dos
 * lecturas, que es justo lo que después no se puede diagnosticar.
 *
 * @param {Array} paginas  páginas leídas con la configuración que ARMA los bloques
 * @returns {Array<{numero:number, y0:number, y1:number}>}  vacío si no forman
 */
export function bandasDeTotalesSantanderCredito(paginas, margen = MARGEN_BANDA_BLOQUE) {
  const loc = localizarTotalesSantanderCredito(paginas || []);
  if (!loc.ok) return [];
  const bandas = [];
  for (const bloque of [loc.resumen, loc.pie]) {
    const b = bandaDeFilas(bloque.renglones, margen);
    if (b) bandas.push({ numero: bloque.numero, ...b });
  }
  return bandas;
}

/** Holgura de ALINEACIÓN de la columna derecha del bloque de totales, en puntos. Medida
 *  sobre los 14 estados: los cuatro renglones caen dentro de ±1 pt; 6 deja margen de OCR
 *  sin llegar a la siguiente columna, que está a ~60 pt. */
export const TOL_COLUMNA_TOTALES = 6;

/**
 * El primer IMPORTE a la DERECHA de una etiqueta (frase de hasta 6 palabras contiguas) dentro
 * de una fila visual. `veto` descarta el match cuando la frase EXTENDIDA (hasta 3 palabras
 * más) matchea otra etiqueta que contiene a ésta como prefijo.
 *
 * `xMarcador` (opcional, SPEC-F2§H1) exige además que el token INMEDIATAMENTE ANTERIOR al
 * importe caiga en esa columna. Es lo que ancla el bloque de HSBC, donde los importes NO
 * comparten borde derecho y el renglón sí comparte su marcador de signo. Sin el parámetro el
 * comportamiento es el de siempre: `santander-débito` no se entera.
 *
 * @returns {{v:number, x:number}|null} el valor en centavos y la `x` DERECHA de su importe
 *   (con la que se comprueba que los renglones del bloque compartan columna).
 */
function importeTrasEtiqueta(fila, re, veto = null, xMarcador = null, recomponer = false, signoPegado = false) {
  for (const desde of trasLaEtiqueta(fila, re, veto)) {
    // SPEC-F1§A2 — EL IMPORTE PARTIDO VA PRIMERO, y sólo cuando el llamador lo pide. Si el OCR
    // cortó el número en dos, el bucle de abajo lo SALTA (no tiene forma de importe) y se queda
    // con el siguiente importe de la fila fusionada, que es el de la COLUMNA VECINA. Cuando hay
    // un importe legible, `importePartidoEnTokens` se aparta sola y no cambia nada.
    if (recomponer) {
      const rec = importePartidoEnTokens(fila.slice(desde));
      if (rec) return { v: rec.v, x: rec.x, recompuesto: rec.piezas };
    }
    // El PRIMER importe que sigue a la etiqueta. `agruparFilas` ya ordenó la fila por `x`,
    // así que "el siguiente token" es "el de más a la derecha" y no hace falta re-comprobarlo:
    // acá vivía un `if (fila[k].x < fila[j].x2) continue` que MEDIDO sobre los 14 estados se
    // ejecuta 0 veces (poda sum-neutral, misma salida en los 14). Si un día las cajas del OCR
    // se solapan y se cuela el importe de la columna vecina, quien lo caza es la ALINEACIÓN
    // del bloque, que sí está probada.
    for (let k = desde; k < fila.length; k++) {
      if (formaToken(fila[k].texto) !== "IMPORTE") continue;
      if (xMarcador !== null) {
        const prev = fila[k - 1];
        if (!prev || Math.abs(prev.x2 - xMarcador) > TOL_COLUMNA_TOTALES) break;
      }
      const c = parseImporteACentavos(fila[k].texto);
      if (c === null) break;
      // SPEC-F2§B11 (enmienda 2026-10-04) — el SIGNO IMPRESO COMO TOKEN PROPIO. Sólo cuando el
      // llamador lo pide (hoy: el RESUMEN de `santander-crédito`) y sólo si el token INMEDIATO a
      // la izquierda del importe es un guion o un `-$`. Un `$` solo no es un signo, y un importe
      // que ya trae el suyo no se vuelve a voltear. (`k − 1` siempre existe: antes del importe
      // está, por lo menos, la etiqueta.)
      if (signoPegado && c > 0 && RE_SIGNO_PEGADO.test(fila[k - 1].texto)) {
        return { v: -c, x: fila[k].x2 };
      }
      return { v: c, x: fila[k].x2 };
    }
  }
  return null;
}

/**
 * SPEC-F2§B11 (enmienda 2026-10-04) — el MENOS que el OCR separó del importe. MEDIDO sobre los
 * estados reales de `santander-crédito` (canal leak-safe: formas de token y signos): el banco
 * imprime un saldo A FAVOR con un `-` delante del `$`, y el OCR —tesseract Y el refuerzo Vision, las
 * dos lecturas del perfil— lo devuelve como un token propio `-$` pegado a la izquierda del importe. `RE_IMPORTE` no lo admite como parte del número
 * (acepta `$-1.00` y `-1.00`, no `-$1.00`) y `importeTrasEtiqueta` salta lo que no tiene forma de
 * importe, así que el signo se TIRABA y la aserción salía positiva: una DEUDA donde el papel dice
 * saldo a favor. Se aceptan las dos formas que nombra el diagnóstico —`-$` y `-` suelto— y nada
 * más: otros guiones (`−`, `–`, `—`) no están medidos y se declaran fuera.
 */
const RE_SIGNO_PEGADO = /^-\$?$/;

/**
 * Los ARRANQUES (índice del token siguiente) de cada match de `re` en la fila, en el mismo orden
 * en que los recorría `importeTrasEtiqueta`: frases de hasta 6 palabras contiguas, con el `veto`
 * de la frase EXTENDIDA (hasta 3 palabras más) que descarta la etiqueta que contiene a ésta como
 * prefijo. Vive aparte porque hay DOS preguntas sobre el mismo match —«¿cuál es su importe?» y
 * «¿había dígitos que no se pudieron leer?»— y contestarlas con dos copias del matcher es cómo
 * se separan: la que se queda atrás nombra un renglón que la otra no está mirando.
 */
function trasLaEtiqueta(fila, re, veto = null) {
  const out = [];
  for (let i = 0; i < fila.length; i++) {
    for (let j = i; j < Math.min(i + 6, fila.length); j++) {
      const frase = normalizarTexto(fila.slice(i, j + 1).map((w) => w.texto).join(" ")).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
      if (!re.test(frase)) continue;
      if (veto) {
        const ext = normalizarTexto(fila.slice(i, Math.min(j + 4, fila.length)).map((w) => w.texto).join(" ")).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
        if (veto.test(ext)) continue;
      }
      out.push(j + 1);
    }
  }
  return out;
}

/**
 * SPEC-F1§A2 — RECOMPONE un importe que el OCR PARTIÓ en tokens contiguos. PURA.
 *
 * EL DEFECTO QUE CIERRA, y la medición que lo nombra (recibo 0113 §5, los 14 estados reales):
 * la causa de los `bloque-de-totales-no-formado` del débito es **daño de OCR en UN renglón del
 * bloque — «`= SALDO FINAL` PARTIDO en dos tokens que ya no son un importe»**. El número está
 * impreso entero; lo que se partió es la SEGMENTACIÓN DE PALABRAS del OCR, que no es un hecho
 * del documento. Y el lector no se limitaba a perderlo: `importeTrasEtiqueta` salta los tokens
 * sin forma de importe, así que se quedaba con el SIGUIENTE importe de la fila fusionada —el de
 * la COLUMNA VECINA— y de ahí sale el motivo que se emitía: las cuatro etiquetas traen importe y
 * ninguna cuádrupla comparte columna. **El motivo acusaba a la maquetación de un defecto de la
 * LECTURA**, la misma clase de motivo falso que cerraron los recibos 0121, 0130, 0131 y 0146.
 *
 * NO INVENTA UN DÍGITO, y son DOS condiciones las que lo garantizan:
 *
 * (a) **el run arranca en el PRIMER token con dígito después de la etiqueta y NINGUNA de sus
 *     piezas puede ser un importe LEGIBLE** —ni la semilla ni una continuación—. Si hay uno, no
 *     hay nada partido que recomponer y esta función se aparta (`null`), así que el camino de
 *     siempre decide. Sin esa condición, `DEPÓSITOS 3 1,234.56` —un CONTEO y su importe— uniría
 *     `3` + `1,234.56` = `31,234.56`: un importe perfectamente válido, veinte veces más grande y
 *     falso. La condición es lo único que hace innecesaria una holgura en puntos entre las piezas,
 *     que sería la medición de hoy disfrazada de regla. De ella sale también que un run de UNA
 *     pieza nunca vuelve con valor: si esa pieza parseara, sería un importe legible y ya nos
 *     habríamos apartado.
 * (b) **la concatenación la acepta o la rechaza el MISMO juez de importes del repo**
 *     (`parseImporteACentavos` sobre `RE_IMPORTE`), que no se toca ni se afloja. Un dígito leído
 *     como LETRA (`5,50O.00`) no se recompone: se rechaza. Eso es correcto — ahí el documento no
 *     dice qué dígito era, y adivinarlo es justo lo que este repo no hace.
 *
 * Se devuelve el run MÁS CORTO que el juez acepta, así que no hay ambigüedad que desempatar (de
 * un arranque fijo sale un solo run por longitud). Y quien autoriza el resultado no es esta
 * función: es la ECUACIÓN del propio bloque, que el localizador exige EXACTA.
 *
 * @param {Array<{texto:string,x:number,x2:number}>} tokens  los que siguen a la etiqueta
 * @returns {{v:number, x:number, piezas:number}|null}  `x` es el borde DERECHO del número entero
 */
export function importePartidoEnTokens(tokens) {
  let ini = -1;
  for (let i = 0; i < tokens.length; i++) if (/\d/.test(tokens[i].texto)) { ini = i; break; }
  if (ini < 0) return null;                       // nada impreso con dígitos: nada que recomponer
  let s = "";
  for (let k = ini; k < tokens.length; k++) {
    if (formaToken(tokens[k].texto) === "IMPORTE") return null;   // EL GUARD (a), una sola vez
    s += tokens[k].texto;
    const c = parseImporteACentavos(s);
    if (c !== null) return { v: c, x: tokens[k].x2, piezas: k - ini + 1 };
  }
  return null;
}

/**
 * SPEC-F2§H1-C4 — la fila que trae SÓLO el marcador del cierre y su importe, sin texto.
 *
 * A 450 dpi el rótulo `pago para no generar` queda en una banda y su `=` + importe en la de
 * ABAJO (deriva medida 8.2 pt > tol 3.0 de `agruparFilas`). Para poder leerlos como uno hay
 * que reconocer la banda de abajo como «lo único que falta del cierre»: UN solo importe,
 * anclado en la columna del marcador (`columnaDeMarcadorHSBC`), y NINGUNA palabra con letras
 * (el marcador `=`/`+`/`-`/`$` no las tiene). Si trae texto de verdad, es OTRO renglón y no
 * se une — una descripción envuelta al cierre no puede convertirse en su importe. Lo sigue
 * autorizando la ecuación EXACTA del bloque: si no cierra, no entra.
 *
 * @param {Array<{texto:string,x:number,x2:number}>} fila
 * @param {number} xm  columna del marcador de signo
 * @returns {boolean}
 */
function filaSoloMarcadorImporte(fila, xm) {
  if (!fila || fila.length < 2) return false;
  let importes = 0;
  for (let k = 0; k < fila.length; k++) {
    if (/[a-z]/i.test(fila[k].texto)) return false;
    if (formaToken(fila[k].texto) !== "IMPORTE") continue;
    importes++;
    const prev = fila[k - 1];
    if (!prev || Math.abs(prev.x2 - xm) > TOL_COLUMNA_TOTALES) return false;
  }
  return importes === 1;
}

/**
 * SPEC-F2§H1 — el bloque de totales de HSBC: el RESUMEN DE CARGOS Y ABONOS DEL PERIODO,
 * que es la ecuación de flujo del formato CONDUSEF y viene en OCHO renglones:
 *
 *     (=) adeudo del periodo anterior
 *     (+) cargos y compras no a meses    (+) cargos y compras a meses capital
 *     (+) monto de intereses             (+) monto de comisiones
 *     (+) iva de intereses y comisiones
 *     (-) pagos y abonos
 *     (=) pago para no generar intereses
 *
 * Tres decisiones, cada una FORZADA por una medición sobre los 8 estados reales (× 3 DPI):
 *
 * (a) EL ANCLA POSICIONAL ES EL MARCADOR DE SIGNO, no el borde del importe. La página del
 *     resumen es de DOS COLUMNAS y `agruparFilas` las fusiona, igual que en santander-débito
 *     — pero acá el guard de aquél NO aplica: los importes del bloque **no comparten borde
 *     derecho** (medido: sus x2 se reparten entre 203 y 275, porque el renglón del adeudo y
 *     el de los pagos van en cuerpo mayor). Lo que SÍ comparten es el `(+)/(-)/(=)` que abre
 *     cada renglón, en x2 = 177 ± 1 en los 8 estados y en los tres DPI. Ésa es la columna, y
 *     se DERIVA del documento en cada corrida (`columnaDeMarcadorHSBC`): una `x` fija sería
 *     la medición de hoy disfrazada de regla.
 *
 * (b) `cargos` es la SUMA de los cinco componentes declarados, porque el bloque NO imprime un
 *     total de cargos: imprime las cinco clases del formato. Sumar lo que el documento declara
 *     no es derivar un cierre — `saldo_cierre` se LEE (`asercionSeriaPosible` lo exige leído,
 *     no calculado, o el cuadre se vuelve tautología).
 *
 * (c) EL GUARD ES LA ECUACIÓN DEL PROPIO BLOQUE: anterior + Σcargos − pagos == cierre. No es
 *     celo, es lo único que sostiene (b): si el OCR daña UN componente, la suma queda corta y
 *     el bloque entero se RECHAZA en vez de entrar como un cargo menor. Medido: cierra EXACTA
 *     (delta 0) en 7 de los 8 estados, en los tres DPI. El octavo trae el importe del cierre
 *     con el separador de miles leído como punto (`$#.#.#`) en los tres DPI: no parsea, y se
 *     rechaza — recuperarlo pidiendo aflojar `RE_IMPORTE` sería adivinar el valor.
 *
 * POR QUÉ `pago para no generar intereses` ES EL CIERRE y no `saldo deudor total`: es el mismo
 * campo que amex ya declara `saldo_cierre` (§B3), y acá lo CONFIRMA la ecuación — con él cierra
 * 7/8 y con `saldo deudor total` no cierra en ninguno (`saldo deudor total` suma además el
 * componente a meses, como en bbva §D1).
 *
 * Las etiquetas se matchean FLOJAS a propósito (`pago para no generar`, sin `intereses`):
 * medido, el rótulo se PARTE en dos renglones visuales y `agruparFilas` no lo reúne.
 *
 * ── SON DOS BLOQUES, Y CADA UNO CONTESTA UNA PREGUNTA DISTINTA (recibo 0141bis) ─────────────
 *
 * Hasta que este perfil tuvo lector de filas, lo de arriba era todo: el bloque CONDUSEF servía
 * la ASERCIÓN DE SALDO y nadie le pedía nada más. Con el lector puesto aparece la segunda
 * pregunta —¿la Σ de lo que acabo de leer da contra lo que el documento declara?— y para ÉSA
 * el bloque CONDUSEF es **el juez equivocado**: sus cinco componentes de cargo incluyen
 * intereses, IVA, comisiones y el capital a meses, que NO son filas del desglose. Es la misma
 * forma que §B11 en santander-crédito y §D1 en bbva, y ya estaba escrito en AGENTS.md —
 * faltaba cablearlo.
 *
 *   · `saldo_anterior` / `saldo_cierre`  ← el BLOQUE CONDUSEF (la aserción de saldo)
 *   · `cargos` / `pagos`                 ← el PIE DEL DESGLOSE (`TOTAL CARGOS`/`TOTAL ABONOS`),
 *     que totaliza LA MISMA TABLA que el lector acaba de leer. Es el mejor cuadre posible:
 *     mide al lector contra el renglón que el banco imprimió debajo de lo que leyó.
 *
 * Y POR ESO SE DECLARA `resumen` (§B10, recibo 0130): con los cuatro operandos saliendo de DOS
 * bloques, la ecuación de la guarda 1 dejaría de ser una identidad y pasaría a medir una
 * COINCIDENCIA — verde cuando los dos bloques resultan iguales, y roja con un motivo que
 * ACUSA AL BANCO de imprimir totales inconsistentes. Con `resumen` la guarda juzga el bloque
 * que el documento SÍ declara. La consecuencia medida y BUSCADA: la guarda 2c
 * (`pie-y-resumen-no-concuerdan`) le cierra a este emisor la puerta de `descuadre-explicable`
 * en todo mes con intereses, IVA, comisiones o capital a meses — que es exactamente la
 * advertencia (4) del bloque de arriba, ahora hecha guard en vez de motivo para no cablear.
 *
 * SIN PIE NO HAY TOTALES, y es fail-closed con el motivo del alcance: `cargos`/`pagos` son los
 * operandos del cuadre, y un bloque de totales sin ellos entregaría una aserción sobre un
 * detalle que nadie comprobó.
 */
export function extraerTotalesHSBC(paginas) {
  const CARGOS = {
    // el rótulo lleva una palabra variable en medio ("...y compras no a meses"); lo que NO
    // varía es el `no a meses` que lo separa del renglón siguiente (`a meses capital`).
    cargos_no_meses: { re: /cargos .{0,20}no a meses/ },
    cargos_a_meses: { re: /cargos y compras a meses capital/ },
    intereses: { re: /monto de intereses/ },
    // El señuelo existe —la columna DERECHA imprime `monto de comisiones totales`, que contiene
    // a esta etiqueta como prefijo— pero acá NO lleva veto de prefijo, y es una PODA medida, no
    // un olvido: quien ya lo bloquea es el ANCLA DEL MARCADOR (el importe del señuelo vive en la
    // columna derecha, y el token que lo precede está a ~370 pt de x2=177). Medido sobre los 8
    // estados: con veto y sin veto, el componente leído es el MISMO en los 8 (0 diferencias).
    // Un veto que no puede ponerse rojo enseña que sostiene algo, y no sostiene nada; el que sí
    // muerde es el ancla, y está probado (§H-2/§H-3). Los dos vetos de santander-débito siguen
    // vivos porque allá el ancla es otra y ahí SÍ muerden.
    comisiones: { re: /monto de comisiones/ },
    iva: { re: /iva de intereses y comisiones/ },
  };
  const OTROS = {
    saldo_anterior: { re: /adeudo del periodo anterior/ },
    pagos: { re: /pagos y abonos/ },
    saldo_cierre: { re: /pago para no generar/ },
  };
  const TODAS = { ...CARGOS, ...OTROS };

  // Las etiquetas VISTAS se cuentan SIN el ancla del marcador y sin exigirles importe: así
  // `totales-incompletos` significa de verdad "esta etiqueta no aparece en NINGUNA página" y no
  // se confunde con "el ancla no sostuvo". Son dos fracasos opuestos —daño de lectura vs. el
  // guard haciendo su trabajo— y con un solo conteo se leían igual.
  const vistas = new Set();
  for (const pg of paginas) {
    for (const fila of agruparFilas(pg.palabras)) {
      const texto = normalizarTexto(fila.map((w) => w.texto).join(" ")).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
      for (const [clave, cfg] of Object.entries(TODAS)) {
        if (!vistas.has(clave) && cfg.re.test(texto)) vistas.add(clave);
      }
    }
  }
  for (const pg of paginas) {
    const filas = agruparFilas(pg.palabras);
    const xm = columnaDeMarcadorHSBC(filas);
    if (xm === null) continue;
    const hit = {};
    for (let i = 0; i < filas.length; i++) {
      const fila = filas[i];
      for (const [clave, cfg] of Object.entries(TODAS)) {
        if (hit[clave]) continue;
        let v = importeTrasEtiqueta(fila, cfg.re, cfg.veto, xm);
        // SPEC-F2§H1-C4 — el rótulo de cierre PARTIDO: `pago para no generar` sin importe en
        // esta banda y, DEBAJO, sólo `=` + importe. Se leen como uno. Alcance cerrado a esta
        // etiqueta y a este emisor; la ecuación exacta del bloque sigue siendo el guard.
        if (v === null && clave === "saldo_cierre" && filaSoloMarcadorImporte(filas[i + 1], xm)) {
          const unida = [...fila, ...filas[i + 1]].sort((a, b) => a.x - b.x);
          v = importeTrasEtiqueta(unida, cfg.re, cfg.veto, xm);
        }
        if (v !== null) hit[clave] = v;
      }
    }
    const faltan = Object.keys(TODAS).filter((k) => !hit[k]);
    if (faltan.length) continue;
    const componentes = Object.keys(CARGOS).map((k) => hit[k].v);
    const cargos = componentes.reduce((s, v) => s + v, 0);
    // (c) LA ECUACIÓN DEL BLOQUE. Una cuádrupla —acá una óctupla— mal armada casi nunca
    // satisface su propia ecuación; que cierre es lo que autoriza a sumar los componentes.
    // Es la MISMA ecuación que `identidadDelResumen` vuelve a correr en la guarda 1 de §B10,
    // sobre los MISMOS números: acá para no DEVOLVER un bloque dañado (un componente comido
    // por el OCR entraría como un cargo menor), allá como gate del veredicto de ingesta.
    if (hit.saldo_anterior.v + cargos - hit.pagos.v !== hit.saldo_cierre.v) {
      return { verificable: false, motivo: "bloque-de-totales-no-cuadra" };
    }
    // El PIE: el otro bloque, el que totaliza la tabla que el lector lee. Sale de la MISMA
    // derivación que el alcance del desglose (`alcanceHSBC`), no de una segunda búsqueda:
    // dos definiciones de "dónde está el pie" se separan, y la que se queda atrás juzga con
    // un renglón que no es el que cierra esa tabla.
    const alc = alcanceHSBC(paginas);
    if (!alc.ok) return { verificable: false, motivo: alc.motivo };
    return {
      verificable: true,
      saldo_anterior: hit.saldo_anterior.v,
      // Los operandos del CUADRE, del PIE. Los del bloque NO se devuelven: miden otro alcance.
      cargos: alc.pie.cargos.v,
      pagos: alc.pie.abonos.v,
      saldo_cierre: hit.saldo_cierre.v,
      // El bloque que el documento DECLARA, para que la guarda 1 de §B10 juzgue una identidad
      // y no una coincidencia entre dos bloques (§D1, recibo 0130).
      // `saldo_regular === saldo_cierre` y `saldo_a_meses: null` NO son un relleno: son una
      // MEDICIÓN de este bloque — cierra en `PAGO PARA NO GENERAR INTERESES`, el revolvente, y
      // no imprime el deudor total (con `saldo deudor total` la ecuación no cierra en ninguno
      // de los 8, ver arriba). La segunda ecuación de `identidadDelResumen` queda por lo tanto
      // trivial ACÁ, y se dice: la que muerde en este emisor es la primera.
      resumen: {
        anterior: hit.saldo_anterior.v,
        cargos: componentes,
        pagos: hit.pagos.v,
        saldo_regular: hit.saldo_cierre.v,
        saldo_cierre: hit.saldo_cierre.v,
        saldo_a_meses: null,
      },
    };
  }
  // DOS fracasos distintos, DOS motivos — igual que santander-débito: "el OCR se comió un
  // renglón" y "las etiquetas están pero no forman bloque" son cosas opuestas.
  if (vistas.size < Object.keys(TODAS).length) {
    return { verificable: false, motivo: "totales-incompletos", faltantes: Object.keys(TODAS).filter((k) => !vistas.has(k)) };
  }
  return { verificable: false, motivo: "bloque-de-totales-no-formado" };
}

/**
 * SPEC-F2§H1 — DISTANCIA máxima entre el borde derecho del rótulo `MONTO` del encabezado y el
 * de un importe de esa columna. MEDIDA sobre los 8 estados reales: el rótulo cierra en
 * x2 = 539-544 y los importes de la columna en 546-553 ⇒ 14 pt cubre el máximo observado.
 *
 * NO ES UN NÚMERO ELEGIDO, Y ES LOAD-BEARING EN LOS DOS SENTIDOS: la columna VECINA de la
 * derecha del desglose cierra en 519-530, o sea a 9-25 pt del mismo rótulo. Con 16 pt esos
 * importes entran, y entran como cargos: medido, la Σ salta DOS órDENES DE MAGNITUD respecto
 * de lo que el pie declara (8 dígitos contra 6). Un guard que se afloja "un poquito" acá no
 * captura un poco de más: cambia de tabla.
 */
export const TOL_COLUMNA_MONTO_HSBC = 14;

/**
 * SPEC-F2§H1 — DÓNDE está el DESGLOSE DE MOVIMIENTOS de HSBC y CUÁL es su columna de MONTO.
 *
 * Las dos cosas las declara el propio documento y por eso se DERIVAN de él, nunca de una `x`
 * fija ni de un número de página:
 *
 *   · el ALCANCE arranca en el ENCABEZADO que el estado imprime (`… DESCRIPCIÓN DEL MOVIMIENTO
 *     … MONTO`) y termina en el PIE (`TOTAL CARGOS` / `TOTAL ABONOS`). Medido sobre los 8
 *     estados: el encabezado aparece 1 o 2 veces por estado —el detalle viene SECCIONADO por
 *     plástico, titular y adicional— y por eso se devuelven TODOS: el que gobierna a una fila
 *     es el último que quedó por encima de ella. El pie aparece EXACTAMENTE UNA vez.
 *   · la COLUMNA DEL MONTO es la `x` derecha del rótulo `MONTO` de ESE encabezado. HSBC declara
 *     UNA sola columna de monto (no un par depósito/retiro como el débito): eso ya lo había
 *     medido el recibo 0116 y esta función lo confirma con el encabezado en la mano.
 *
 * EL PIE **NO** COMPARTE COLUMNA CON EL DETALLE, y saberlo evita el error que más costó medir:
 * `TOTAL ABONOS` cierra en x2 = 559-564 y `TOTAL CARGOS` en 507-527, mientras la columna de
 * monto está en 539-544. Derivar la columna DEL PIE (que es lo natural de intentar) mete la
 * tabla vecina dentro de la suma de movimientos. La columna sale del ENCABEZADO.
 *
 * CALIBRADA Y **NO CABLEADA**, igual que `esMovimientoHSBC`: el perfil sigue sin declarar
 * `esMovimiento`, y el porqué está en `PERFILES.hsbc` con los conteos que lo deciden. Vive acá
 * exportada y con contrato ejecutable para que el día que la LECTURA del desglose esté a la
 * altura, cablearla sea una línea y no una recalibración.
 *
 * FAIL-CLOSED CON MOTIVO: sin encabezado no hay columna, sin pie no hay juez, y un importe del
 * pie que no parsea es un juez ILEGIBLE — nunca un juez ausente. Los tres son fracasos
 * distintos y llevan nombres distintos, la misma doctrina que `localizarTotalesSantanderDebito`.
 *
 * @returns {{ok:true, encabezados:Array<{pagina,fila,xMonto}>,
 *            pie:{pagina, filaCargos, filaAbonos, cargos:{v,x,conf}, abonos:{v,x,conf}}}
 *          | {ok:false, motivo:string}}
 */
export function alcanceDelDesgloseHSBC(paginas) {
  // El rótulo del pie va SIN `DE`: medido, los 8 estados imprimen `TOTAL CARGOS` / `TOTAL
  // ABONOS`. La variante con `de` (la que usa santander-crédito §B11) se admite porque el
  // regex la cubre sin costo, no porque este emisor la imprima.
  const RE_CARGOS = /(^| )total (de )?cargos/;
  const RE_ABONOS = /(^| )total (de )?abonos/;

  const encabezados = [];
  let pie = null, vioCargos = false, vioAbonos = false;

  for (const pg of paginas) {
    const filas = agruparFilas(pg.palabras);
    let cargos = null, abonos = null, iC = -1, iA = -1;
    filas.forEach((fila, i) => {
      const pal = fila.map((w) => normalizarTexto(w.texto).replace(/[^a-z0-9]/g, ""));
      // El ENCABEZADO: las tres palabras que lo identifican, y el `MONTO` que da la columna.
      // Se pide `descripcion` Y `movimiento` porque `monto` solo aparece también en el bloque
      // de totales (`monto de intereses`, `monto de comisiones`) y en la tabla a meses
      // (`monto original`): sería el rótulo de otra columna con el mismo nombre.
      if (pal.includes("descripcion") && pal.includes("movimiento")) {
        const k = pal.lastIndexOf("monto");
        // El BORDE IZQUIERDO de la columna lo declara el documento igual que el derecho: es
        // donde termina el rótulo de la columna ANTERIOR, `… DESCRIPCIÓN DEL MOVIMIENTO`.
        // SE ANCLA EN LA PALABRA, NO EN EL TOKEN VECINO, y la diferencia está MEDIDA: entre
        // `movimiento` y `monto` el OCR devuelve RESTOS DE LA RAYA de la celda como tokens
        // (`iv`, `ili`, `li` — basura de dos o tres letras con coordenadas propias). Tomar
        // `fila[k-1].x2` se queda con el resto de la raya en x2≈517 y deja fuera TODOS los
        // importes de cargo, que cierran en 519-530. Es la misma doctrina que §D1:
        // **el nombre es la autoridad**, y un token adyacente no es un nombre.
        const j = pal.lastIndexOf("movimiento");
        if (k >= 0) encabezados.push({ pagina: pg.numero, fila: i, xMonto: fila[k].x2, xIzq: j >= 0 && j < k ? fila[j].x2 : null });
      }
      const texto = normalizarTexto(fila.map((w) => w.texto).join(" ")).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
      const esC = RE_CARGOS.test(texto);
      const esA = !esC && RE_ABONOS.test(texto);
      if (!esC && !esA) return;
      if (esC) vioCargos = true; else vioAbonos = true;
      // El token del importe se busca por su PINTA DE DINERO (dígitos y dos decimales al
      // final), no por `formaToken`: el filete de la celda se le pega al importe del pie en
      // los 8 estados (`[$…`, `|$…`) y entonces `RE_IMPORTE` lo rechaza. Buscarlo así es lo
      // que permite decir "el juez está impreso y NO se pudo leer" en vez de "no hay juez".
      const w = fila.find((x) => /\d/.test(x.texto) && /[.,]\d{2}$/.test(x.texto));
      const hit = w ? { v: parseImporteACentavos(w.texto), x: w.x2, conf: w.conf ?? null } : null;
      if (esC && !cargos) { cargos = hit; iC = i; } else if (esA && !abonos) { abonos = hit; iA = i; }
    });
    // El par del pie comparte PÁGINA: los dos renglones son consecutivos en los 8 estados, pero
    // lo que se exige es la página — un vecino de más entre ellos es daño de lectura, no otro pie.
    if (!pie && iC >= 0 && iA >= 0) pie = { pagina: pg.numero, filaCargos: iC, filaAbonos: iA, cargos, abonos };
  }

  if (!encabezados.length) return { ok: false, motivo: "desglose-sin-encabezado" };
  if (!pie) return { ok: false, motivo: vioCargos || vioAbonos ? "pie-del-desglose-incompleto" : "desglose-sin-pie" };
  // Un importe que el OCR rompió NO es un pie ausente: el juez está impreso y no se pudo leer.
  if (!pie.cargos || pie.cargos.v === null) return { ok: false, motivo: "pie-de-cargos-ilegible" };
  if (!pie.abonos || pie.abonos.v === null) return { ok: false, motivo: "pie-de-abonos-ilegible" };
  return { ok: true, encabezados, pie };
}

/**
 * SPEC-F2§H1 — ¿esta fila visual es del DESGLOSE, y cuál es su columna de monto?
 *
 * Gobierna el ÚLTIMO encabezado que quedó por encima de la fila (el detalle viene seccionado
 * por plástico y cada sección reimprime el suyo), y el límite de abajo es el pie. Fuera de esos
 * límites una fila fechada no es un movimiento del periodo: puede ser de la tabla A MESES o de
 * las páginas de leyendas, que traen filas de la MISMA forma.
 */
export function esFilaDelDesgloseHSBC(alcance, pagina, fila) {
  if (!alcance || !alcance.ok) return { dentro: false, xMonto: null, xIzq: null };
  const antes = (a, b) => a.pagina < b.pagina || (a.pagina === b.pagina && a.fila < b.fila);
  const pos = { pagina, fila };
  const enc = alcance.encabezados.filter((e) => antes(e, pos)).pop();
  if (!enc) return { dentro: false, xMonto: null, xIzq: null };
  const finPie = { pagina: alcance.pie.pagina, fila: Math.min(alcance.pie.filaCargos, alcance.pie.filaAbonos) };
  if (!antes(pos, finPie)) return { dentro: false, xMonto: null, xIzq: null };
  return { dentro: true, xMonto: enc.xMonto, xIzq: enc.xIzq ?? null };
}

/**
 * SPEC-F2§H1 — el IMPORTE de la columna `MONTO` de una fila del desglose. `null` si no hay.
 *
 * ── LA COLUMNA ES ASIMÉTRICA, Y ÉSE ERA EL DEFECTO ─────────────────────────────────────────
 *
 * `TOL_COLUMNA_MONTO_HSBC` nunca estuvo mal MEDIDO: su medición dice que los importes de la
 * columna cierran hasta 14 pt **a la DERECHA** del rótulo (rótulo en x2 539-544, importes en
 * 546-553). Lo que estaba mal era aplicarlo **SIMÉTRICAMENTE**, porque el lado izquierdo nunca
 * se midió: se supuso espejado. Y no lo es — dentro de la MISMA celda que el banco dibuja,
 * abonos y cargos no se alinean igual: los abonos cierran a Δ +7…+10 del rótulo y los cargos a
 * Δ −14…−25. Una ventana simétrica de ±14 admite los 9 abonos y deja fuera los 22 cargos, y de
 * ahí sale, ENTERO, el «CERO filas de cargo en la columna de MONTO» de los recibos 0129 y 0132.
 * No era que el texto no estuviera: era que la regla lo buscaba del lado equivocado.
 *
 * EL BORDE IZQUIERDO NO NECESITA CONSTANTE: LO DECLARA EL DOCUMENTO. Es el final del rótulo
 * anterior del mismo encabezado (`… DESCRIPCIÓN DEL MOVIMIENTO` → `MONTO`), leído en cada
 * corrida — la misma doctrina que `columnasSantanderDebito` (§A2) y `columnaDeMarcadorHSBC`.
 * Escribir acá un «−25» sería la medición de hoy disfrazada de regla, y encima una medición de
 * un corpus de 9 estados.
 *
 * POR QUÉ ESTO NO ABRE LA PUERTA QUE 0129 CERRÓ. Su advertencia («con 16 pt entra la tabla
 * vecina y la Σ salta dos órdenes de magnitud») se midió sobre el ráster CON filete, donde lo
 * que entraba era basura. Acá hay otros tres guards antes que éste, y ninguno se aflojó:
 * la silueta exige EXACTAMENTE UN importe en la fila (la tabla A MESES trae 3 o 5) · el ALCANCE
 * encierra la fila entre el encabezado y el pie · y el juez final sigue siendo el CUADRE contra
 * el pie que el propio documento imprime, al centavo. La autorización no la da una tolerancia:
 * la da el cuadre.
 *
 * FAIL-CLOSED: sin borde izquierdo declarado (un encabezado donde `MONTO` es la primera
 * palabra) NO se inventa uno — se devuelve `null` y esa fila no entra.
 */
export function montoDelDesgloseHSBC(palabras, { xMonto, xIzq } = {}, tol = TOL_COLUMNA_MONTO_HSBC) {
  if (!Number.isFinite(xMonto) || !Number.isFinite(xIzq)) return null;
  const hit = (palabras || []).find((w) => formaToken(w.texto) === "IMPORTE"
    && w.x > xIzq && w.x2 <= xMonto + tol);
  return hit ? parseImporteACentavos(hit.texto) : null;
}

// ─── SPEC-F2§H1 (C3) — LA TABLA A: las compras NUEVAS a meses que el pie cuenta y el desglose no ──
//
// EL HECHO, MEDIDO sobre los 9 estados de hsbc (informe `finanzas-hsbc-pendientes` §3-§4): el
// `TOTAL CARGOS` del pie cuenta COMPLETA la compra nueva a meses del periodo —el renglón «1 de N»
// de la tabla «A) COMPRAS Y CARGOS DIFERIDOS A MESES SIN INTERESES», por su MONTO ORIGINAL—, y en
// algunos meses el banco NO la reimprime como renglón de la tabla C (la que el lector lee). En
// 2026-02 la diferencia contra el pie es EXACTAMENTE ese monto original; en 2026-08 la misma clase
// de partida SÍ viene también en la tabla C y el pie la cuenta UNA vez. Con N = 1 la regla no
// distingue los dos casos por la forma, así que QUIEN DECIDE ES EL CUADRE (ver
// `compras-nuevas-a-meses.mjs`): esto sólo LEE la tabla, y nada de lo que lee entra a ningún lado
// por sí mismo.
//
// LA TABLA SE LEE POR LOS NOMBRES QUE EL BANCO IMPRIME, nunca por orden de token ni por una `x`:
//   · las SECCIONES por su título —`… a meses SIN intereses` (A), `… CON intereses` (B),
//     `… compras regulares` (C)—, y es la palabra `sin`/`con` la que separa A de B, no la letra
//     del inciso (un `A)` leído como `4)` no cambia de tabla);
//   · cada SUB-TABLA arranca en su renglón `TARJETA TITULAR|ADICIONAL` y reimprime su encabezado;
//   · las COLUMNAS salen de ESE encabezado con la maquinaria de §D1 (`encabezadoDeLaTabla` +
//     `columnasDeEncabezado` + `columnaLlamada`): el importe es el que cae bajo `MONTO ORIGINAL`
//     —la fila trae tres, y los otros dos (saldo pendiente, pago requerido) son de otro alcance— y
//     el contador `n de m` el que cae bajo `NUM. DE PAGO`. Medido: el encabezado declara siete
//     columnas en los 4 meses con tabla A, idénticas salvo un corrimiento de página.
//
// TODOS O NINGUNO EMPIEZA ACÁ: para poder decir «éstos son TODOS los renglones nuevos» hay que
// haber leído TODOS los renglones de la tabla. Por eso es FAIL-CLOSED en tres sitios y cada uno
// tiene su motivo: un encabezado sin la columna que hace falta, un renglón de la tabla que no se
// deja leer (sin contador, o «1 de N» sin fecha/monto/descripción legibles), y un renglón con forma
// de tabla a meses (fecha + dos o más importes) que NO cae bajo ningún título A o B reconocido —el
// título que el OCR dañó, o una tabla que cruza el salto de página—. Un renglón VIEJO («k de N»,
// k > 1) no es candidato y no necesita más que su contador.
//
// LA TABLA B (CON intereses) NO APORTA CANDIDATOS, y es una frontera MEDIDA, no un olvido: aparece
// en 1 de 9 estados y con un renglón viejo; que el pie cuente una compra nueva con intereses NO
// está medido. Sus renglones se reconocen (para que el guard de arriba no los tome por huérfanos)
// y no se proponen. Si el pie la contara, el mes no cuadraría y quedaría rechazado RUIDOSO.

/** Las tres secciones que el desglose de hsbc imprime, por su título. PURA sobre el texto normalizado. */
const SECCIONES_HSBC = [
  { seccion: "a", re: /^(\S{1,2} )?compras y cargos diferidos a meses sin intereses$/ },
  { seccion: "b", re: /^(\S{1,2} )?compras y cargos diferidos a meses con intereses$/ },
  { seccion: "c", re: /^(\S{1,2} )?cargos abonos y compras regulares\b/ },
];
const RE_SUBTABLA_HSBC = /^tarjeta (titular|adicional)\b/;
/** El NOMBRE de las dos columnas que hacen falta, tal como el banco las imprime. */
export const COLUMNA_MONTO_ORIGINAL = /\bmonto original\b/;
export const COLUMNA_CONTADOR_DE_PAGO = /\bde pago\b/;
const RE_CONTADOR = /^(\d{1,3}) ?de ?(\d{1,3})$/;

function textoDeTitulo(fila) {
  return normalizarTexto(fila.map((w) => w.texto).join(" ")).replace(/[^a-z0-9) ]/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * SPEC-F2§H1 (C3) — las compras NUEVAS a meses de las tablas A de un estado de hsbc. PURA.
 *
 * Candidata = renglón de una tabla A con contador `1 de N` y FECHA DE LA OPERACIÓN en el periodo
 * o en el mes anterior (el periodo de una tarjeta corre de un corte al siguiente). Cada una viaja
 * con su MONTO ORIGINAL en magnitud (el signo lo pone quien la adopta), su fecha, su descripción
 * tal como se leyó y su localizador (`ref`, página, banda) — el mismo vocabulario que las filas
 * de `extraerMovimientos`.
 *
 * @returns {{ok:true, candidatas:Array, tablas:number, renglones:number, viejos:number,
 *            fuera_de_ventana:number} | {ok:false, motivo:string, ref?:string, detalle?:string}}
 */
export function comprasNuevasAMesesHSBC(paginas, { periodo } = {}) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(periodo || ""));
  if (!m) return { ok: false, motivo: "periodo-invalido" };
  const pa = Number(m[1]), pm = Number(m[2]);
  const anterior = pm === 1 ? { anio: pa - 1, mes: 12 } : { anio: pa, mes: pm - 1 };
  const enVentana = (f) => (f.anio === pa && f.mes === pm) || (f.anio === anterior.anio && f.mes === anterior.mes);

  const candidatas = [];
  let tablas = 0, renglones = 0, viejos = 0, fueraDeVentana = 0;
  for (const pg of paginas || []) {
    const filas = agruparFilas(pg.palabras);
    // A qué sección pertenece cada renglón: la del último título que quedó arriba EN ESTA PÁGINA.
    // No se hereda del otro lado del salto: una tabla que cruza la página deja renglones sin
    // sección, y el guard de abajo los nombra en vez de adivinarles la tabla.
    const seccionDe = [];
    let actual = null;
    filas.forEach((fila, i) => {
      const t = textoDeTitulo(fila);
      const s = SECCIONES_HSBC.find((x) => x.re.test(t));
      if (s) actual = { seccion: s.seccion, titulo: i };
      seccionDe.push(s ? null : actual);
    });
    for (let i = 0; i < filas.length; i++) {
      const tk = filas[i].map((w) => w.texto);
      const nImp = tk.filter((t) => formaToken(t) === "IMPORTE").length;
      const sec = seccionDe[i];
      if (parseFechaBBVA(tk[0]) && nImp >= 2 && !(sec && (sec.seccion === "a" || sec.seccion === "b"))) {
        return { ok: false, motivo: "renglon-a-meses-fuera-de-seccion", ref: `p${pg.numero}:${i + 1}` };
      }
    }
    // Las sub-tablas de cada sección A: arrancan en el título o en su renglón `TARJETA …`.
    for (let i = 0; i < filas.length; i++) {
      const sec = seccionDe[i];
      const esInicio = (sec === null && SECCIONES_HSBC[0].re.test(textoDeTitulo(filas[i])))
        || (sec?.seccion === "a" && RE_SUBTABLA_HSBC.test(textoDeTitulo(filas[i])));
      if (!esInicio) continue;
      // El primer renglón con un importe es el primero de datos; lo que hay en medio es el encabezado.
      let k = i + 1;
      const finDeSub = (j) => j >= filas.length || seccionDe[j] === null || RE_SUBTABLA_HSBC.test(textoDeTitulo(filas[j]));
      while (!finDeSub(k) && !filas[k].some((w) => formaToken(w.texto) === "IMPORTE")) k++;
      if (finDeSub(k)) continue; // sub-tabla sin renglones (p. ej. el título seguido de su `TARJETA …`)
      tablas += 1;
      const columnas = columnasDeEncabezado(encabezadoDeLaTabla(filas, i + 1, k));
      const colMonto = columnaLlamada(columnas, COLUMNA_MONTO_ORIGINAL);
      const colCont = columnaLlamada(columnas, COLUMNA_CONTADOR_DE_PAGO);
      const ref0 = `p${pg.numero}:${k + 1}`;
      if (!colMonto) return { ok: false, motivo: "tabla-a-sin-columna", detalle: "monto-original", ref: ref0 };
      if (!colCont) return { ok: false, motivo: "tabla-a-sin-columna", detalle: "contador-de-pago", ref: ref0 };
      for (let r = k; !finDeSub(r); r++) {
        const fila = filas[r];
        if (!fila.some((w) => formaToken(w.texto) === "IMPORTE")) continue; // descripción partida, pie de página
        renglones += 1;
        const ref = `p${pg.numero}:${r + 1}`;
        const ilegible = (detalle) => ({ ok: false, motivo: "renglon-de-tabla-a-ilegible", detalle, ref });
        const cont = RE_CONTADOR.exec(normalizarTexto(fila.filter((w) => caeEnLaColumna(colCont, w)).map((w) => w.texto).join(" ")));
        if (!cont) return ilegible("contador");
        if (Number(cont[1]) !== 1) { viejos += 1; continue; }
        const fecha = parseFechaBBVA(fila[0].texto);
        const iso = fecha ? resolverFechasExplicitas([fecha]) : null;
        if (!iso?.ok) return ilegible("fecha");
        const montos = fila.filter((w) => formaToken(w.texto) === "IMPORTE" && caeEnLaColumna(colMonto, w));
        const centavos = montos.length === 1 ? parseImporteACentavos(montos[0].texto) : null;
        if (!Number.isInteger(centavos) || centavos <= 0) return ilegible("monto-original");
        // La descripción es lo que hay entre la fecha y la columna del monto: lo que el banco imprime
        // ahí, sin interpretarlo. Lo de la derecha son las columnas numéricas.
        const descripcion = fila.slice(1).filter((w) => w.x2 < colMonto.x && formaToken(w.texto) !== "IMPORTE")
          .map((w) => w.texto).join(" ").trim();
        if (!descripcion) return ilegible("descripcion");
        if (!enVentana(fecha)) { fueraDeVentana += 1; continue; }
        const ys = fila.map((w) => w.y).filter((y) => Number.isFinite(y));
        candidatas.push({
          ref, pagina: pg.numero, y0: ys.length ? Math.min(...ys) : null, y1: ys.length ? Math.max(...ys) : null,
          fecha: iso.fechas[0], descripcion, centavos,
        });
      }
    }
  }
  return { ok: true, candidatas, tablas, renglones, viejos, fuera_de_ventana: fueraDeVentana };
}

/**
 * SPEC-F2§H1 — la columna del MARCADOR DE SIGNO del bloque de HSBC, leída del documento.
 * Es la `x` derecha más repetida entre los tokens que preceden a un importe: el `(+)`, `(-)`
 * o `(=)` que abre cada renglón del resumen. Se exige un mínimo de renglones para no
 * confundirla con una coincidencia suelta (el bloque tiene 8; con menos de 5 no es un bloque).
 * Devuelve null si no hay tal columna ⇒ la página no trae el bloque.
 */
export function columnaDeMarcadorHSBC(filas, minimo = 5) {
  const cuenta = new Map();
  for (const fila of filas) {
    for (let k = 1; k < fila.length; k++) {
      if (formaToken(fila[k].texto) !== "IMPORTE") continue;
      const x2 = Math.round(fila[k - 1].x2);
      cuenta.set(x2, (cuenta.get(x2) || 0) + 1);
    }
  }
  let mejor = null;
  for (const [x2, n] of cuenta) if (!mejor || n > mejor.n) mejor = { x2, n };
  return mejor && mejor.n >= minimo ? mejor.x2 : null;
}

/**
 * SPEC-F2§H1 — la deriva vertical que una banda tiene que absorber para no dejar en el fondo
 * una copia de lo que la región vino a reemplazar. MEDIDA sobre los 8 estados, comparando la
 * `y` de cada renglón del bloque entre las dos lecturas del MISMO raster: máximo 4.8 pt (cada
 * lectura arma sus líneas por su cuenta y la banda de una palabra sale del tope de SU línea).
 * 6 pt es ese máximo con holgura, y sigue siendo menos que el alto de un renglón del desglose
 * (~9 pt medido), así que la banda no puede tragarse un movimiento vecino.
 */
export const MARGEN_BANDA_BLOQUE = 6;

/**
 * SPEC-F2§H1 — DÓNDE vive el bloque de totales de HSBC, para que esa banda se lea con la
 * configuración de OCR que lo arma y el resto de la página con la que lee el desglose.
 *
 * La banda se DERIVA del documento, nunca de una `y` fija: son las filas ancladas en la
 * columna del marcador de signo (`columnaDeMarcadorHSBC`), que es la misma ancla con la que
 * `extraerTotalesHSBC` lee los importes. Una sola definición de "dónde está el bloque" para
 * las dos cosas — dos definiciones se separan, y la que se quede atrás manda a leer con la
 * configuración equivocada justo la región que se quería salvar.
 *
 * MEDIDO sobre los 8 estados: la columna forma en UNA página (la 2), la banda cae en
 * y ∈ [414, 516], y CERO filas fechadas del desglose caen ahí en la otra lectura. O sea que
 * las dos regiones no se disputan un renglón — la partición no le quita un movimiento a nadie.
 *
 * @param {Array} paginas  páginas leídas con la configuración que ARMA el bloque
 * @returns {Array<{numero:number, y0:number, y1:number}>}  vacío si el bloque no forma
 */
export function bandaDelBloqueHSBC(paginas, margen = MARGEN_BANDA_BLOQUE) {
  const out = [];
  for (const pg of paginas || []) {
    const filas = agruparFilas(pg.palabras);
    const xm = columnaDeMarcadorHSBC(filas);
    if (xm === null) continue;
    const ys = filas
      .filter((fila) => fila.some((w, k) => k > 0 && formaToken(w.texto) === "IMPORTE"
        && Math.abs(fila[k - 1].x2 - xm) <= TOL_COLUMNA_TOTALES))
      .flat().map((w) => w.y);
    if (!ys.length) continue;
    out.push({ numero: pg.numero, y0: Math.min(...ys) - margen, y1: Math.max(...ys) + margen });
  }
  return out;
}

/**
 * SPEC-F2§B11 — totales de una TARJETA DE CRÉDITO Santander. El estado no trae UN bloque:
 * trae DOS, en páginas distintas, y cada uno contesta una pregunta distinta.
 *
 *   · el RESUMEN (portada del periodo) declara el saldo con que el mes ABRIÓ y con el que
 *     CIERRA:  `ADEUDO DEL PERIODO ANTERIOR`  y  `SALDO DEUDOR TOTAL`;
 *   · el PIE DEL DETALLE declara lo que se movió en el periodo:
 *     `TOTAL DE CARGOS`  y  `TOTAL DE ABONOS`.
 *
 * POR QUÉ IMPORTA QUE SEAN DOS. El cuadre de `verificarContraTotales` compara la SUMA DE LAS
 * FILAS CAPTURADAS contra `−cargos + pagos`, y ésos son justo los del PIE — el pie totaliza la
 * misma tabla que el lector acaba de leer. Es el mejor cuadre posible: mide al lector contra
 * el renglón que el propio banco imprimió debajo de lo que leyó. Los del resumen NO sirven
 * para eso (llevan intereses, IVA y el componente a meses, que no son filas del detalle) y por
 * eso van SÓLO a la aserción de saldo.
 *
 * TRES REGLAS POSICIONALES, cada una forzada por una medición sobre los 21 estados reales:
 *
 * (a) El importe se toma A LA DERECHA de su etiqueta (`importeTrasEtiqueta`, la regla de
 *     0113): la portada es de DOS COLUMNAS y `agruparFilas` las fusiona por banda, así que en
 *     una misma fila visual conviven la etiqueta izquierda CON SU IMPORTE y la derecha con el
 *     suyo. Medido: `adeudo del periodo anterior` cae en x≈300 y `saldo deudor total` en
 *     x≈589 — dos columnas, la misma fila.
 *
 * (b) `TOTAL DE CARGOS` y `TOTAL DE ABONOS` tienen que COMPARTIR COLUMNA Y PÁGINA. No es
 *     celo: el detalle viene SECCIONADO por plástico (`TARJETA TITULAR`, `TARJETA ADICIONAL`)
 *     y un estado puede traer más de un pie. Tomando "el primer TOTAL DE CARGOS que aparezca"
 *     con "el primer TOTAL DE ABONOS que aparezca" se arma un par que no existe en ninguna
 *     parte del documento — y ese par es el que el CUADRE va a usar de juez. Un juez armado a
 *     pedazos no rechaza: aprueba lo que no debe.
 *
 * (c) `ADEUDO DEL PERIODO ANTERIOR` y `SALDO DEUDOR TOTAL` tienen que estar en la MISMA
 *     PÁGINA, por el mismo motivo con otra ropa: el resumen se repite en las páginas de
 *     leyendas y sus valores no siempre son los del periodo.
 *
 * VETO medido: `saldo deudor total` es prefijo de la frase de la leyenda que lo EXPLICA
 * (`… saldo deudor total es la suma del pago para no generar intereses y el saldo a meses`),
 * que aparece en las páginas 4-6 de los 21 estados. Sin el veto, la aserción de saldo podía
 * salir de un renglón de texto legal.
 *
 * LOS CUATRO OPERANDOS DEL CUADRE SALEN DE DOS BLOQUES, Y ESO SE DECLARA (recibo 0146). Mirá el
 * `return`: `saldo_anterior`/`saldo_cierre`/`saldo_a_meses` vienen de `loc.resumen` y
 * `cargos`/`pagos` de `loc.pie` — dos bloques que el documento imprime por separado, y que esta
 * función junta en un solo objeto porque es lo que el CUADRE necesita. Río abajo, la guarda 1 de
 * §B10 leía esos cuatro campos como si fueran UN bloque y medía
 * `anterior − pagos + cargos + a_meses = cierre`, que acá no es una identidad: el pie totaliza LA
 * TABLA del detalle y el `SALDO DEUDOR TOTAL` lleva además intereses, IVA, comisiones y el saldo a
 * meses ENTERO. MEDIDO sobre la fixture sintética de este perfil —que CUADRA EXACTO contra su
 * propio pie, delta 0¢— esa ecuación deja residuo y el instrumento emitía `identidad-interna-rota`,
 * o sea AFIRMABA que el banco imprime totales inconsistentes. Es el defecto de los recibos 0121
 * (ciego a la convención) y 0130 (ciego a los operandos), que a este perfil nunca se le aplicó.
 *
 * NO SE DECLARA `resumen` (§B10/§D1/§H1) PORQUE ESTE DOCUMENTO NO IMPRIME UN BLOQUE DE FLUJO: su
 * portada lleva SALDOS (`ADEUDO DEL PERIODO ANTERIOR`, `SALDO DEUDOR TOTAL`, `SALDO CARGOS A
 * MESES`, `PAGO PARA NO GENERAR INTERESES`), no una apertura con sus componentes de cargo y sus
 * pagos. Inventarle uno sería fabricar una identidad que el banco no imprimió.
 *
 * Y LA BANDERA ES DEL EMISOR, NO DE ESTE DOCUMENTO: se escribe constante a propósito. Derivarla de
 * la corrida (p. ej. `resumen.numero !== pie.numero`) mediría la PAGINACIÓN de hoy —dos bloques
 * pueden caer en la misma página y seguirían siendo dos— y sería la medición de hoy disfrazada de
 * regla, justo al revés de lo que el repo hace con las columnas.
 *
 * @returns {{verificable:true, saldo_anterior, cargos, pagos, saldo_cierre, saldo_a_meses,
 *            operandos_de_dos_bloques:true}}
 *          | {verificable:false, motivo, faltantes?}
 */
export function extraerTotalesSantanderCredito(paginas) {
  const loc = localizarTotalesSantanderCredito(paginas);
  if (loc.ok) {
    return { verificable: true, ...loc.resumen.valores, ...loc.pie.valores, operandos_de_dos_bloques: true };
  }
  return {
    verificable: false,
    motivo: loc.motivo,
    ...(loc.faltantes ? { faltantes: loc.faltantes } : {}),
    // Nombres de CAMPO, jamás importes: es lo que le dice al CLI de qué renglón está hablando
    // (hermano de `ilegibles` en el bloque del débito, recibo 0154).
    ...(loc.ilegibles ? { ilegibles: loc.ilegibles } : {}),
    // Etiquetas de boilerplate, jamás importes: es lo que vuelve accionable el rechazo.
    ...(loc.redacciones ? { redacciones: loc.redacciones } : {}),
  };
}

/**
 * SPEC-F2§B11 + SPEC-F2§H1 — DÓNDE están los DOS bloques de la tarjeta, con sus valores.
 *
 * Misma razón que en el débito (`localizarTotalesSantanderDebito`): el extractor quiere los
 * importes y la REGIÓN de OCR quiere la banda, y las dos preguntas tienen que contestarse con
 * la MISMA definición de dónde está cada bloque. Acá son dos, y viven en páginas distintas: el
 * RESUMEN (portada) y el PIE DEL DETALLE.
 *
 * @returns {{ok:true, resumen:{numero,renglones,valores}, pie:{numero,renglones,valores}}
 *          | {ok:false, motivo:string, faltantes?:Array<string>}}
 */
function localizarTotalesSantanderCredito(paginas) {
  // Un renglón de leyenda que EXPLICA el saldo no es el saldo. Medido en las 21.
  const VETO_DEUDOR = /^saldo deudor total (es|se|de la|la suma)/;
  // `signo: true` — los SALDOS del resumen pueden ser A FAVOR y el banco lo imprime con un `-`
  // que el OCR separa del importe (enmienda 2026-10-04, `RE_SIGNO_PEGADO`). El PIE no: `cargos` y
  // `pagos` son MAGNITUDES de cada lado, y el signo lo pone la ecuación del cuadre.
  const CIERRE = { re: /^saldo deudor total/, veto: VETO_DEUDOR, signo: true };
  const ANTERIOR = { re: /^adeudo del periodo anterior/, signo: true };
  // EL ANCLA DEL PIE SE DERIVA DE `REDACCIONES_DE_PIE`, la MISMA lista que lee el ALCANCE, y no
  // se escribe acá a mano. Ésa era la separación (recibo 0207): el alcance reconocía
  // `TOTAL CARGOS` —sin el `DE`— desde el recibo 0131 y el localizador no, así que en los
  // estados que usan esa redacción el pie se ENCONTRABA (el detalle cortaba bien) y no se LEÍA.
  const CARGOS = { re: anclaDePie("cargos") };
  const ABONOS = { re: anclaDePie("pagos") };
  // OPCIONAL, como el `saldo_a_meses` de bbva (§D1): el componente NO revolvente. Viaja con la
  // aserción; ausente ⇒ null ⇒ las ecuaciones degradan a la forma revolvente.
  const A_MESES = { re: /saldo cargos? a meses/, signo: true };

  const vistas = new Set();
  let resumen = null; // {saldo_anterior, saldo_cierre, saldo_a_meses}
  let pie = null;     // {cargos, pagos}

  for (const pg of paginas) {
    const cand = { ant: [], cie: [], car: [], abo: [], mes: [] };
    for (const fila of agruparFilas(pg.palabras)) {
      const push = (k, clave, cfg) => {
        const v = importeTrasEtiqueta(fila, cfg.re, cfg.veto ?? null, null, false, !!cfg.signo);
        if (v !== null) { cand[k].push({ ...v, fila }); vistas.add(clave); }
      };
      push("ant", "saldo_anterior", ANTERIOR);
      push("cie", "saldo_cierre", CIERRE);
      push("car", "cargos", CARGOS);
      push("abo", "pagos", ABONOS);
      push("mes", "saldo_a_meses", A_MESES);
    }
    // (b) el PAR del pie: misma página (este bucle) y misma columna.
    if (!pie) {
      for (const c of cand.car) for (const a of cand.abo) {
        if (Math.abs(c.x - a.x) <= TOL_COLUMNA_TOTALES) {
          pie = { numero: pg.numero, renglones: [c.fila, a.fila], valores: { cargos: c.v, pagos: a.v } };
          break;
        }
        if (pie) break;
      }
    }
    // (c) el par del RESUMEN: misma página. NO se les exige columna — el resumen es de dos
    // columnas y estas dos etiquetas viven, medido, una en cada una.
    if (!resumen && cand.ant.length && cand.cie.length) {
      resumen = {
        numero: pg.numero,
        renglones: [cand.ant[0].fila, cand.cie[0].fila, ...(cand.mes.length ? [cand.mes[0].fila] : [])],
        valores: {
          saldo_anterior: cand.ant[0].v, saldo_cierre: cand.cie[0].v,
          saldo_a_meses: cand.mes.length ? cand.mes[0].v : null,
        },
      };
    }
  }

  if (resumen && pie) return { ok: true, resumen, pie };
  // CUATRO fracasos distintos, CUATRO motivos distintos, de lo ESPECÍFICO a lo GENÉRICO (la
  // lección de §SD-8b, extendida por 0131 y por 0207 — la misma forma que los cuatro motivos
  // del bloque del débito en el recibo 0154):
  //   · "la etiqueta ESTÁ, con una redacción que el localizador no tiene" ⇒ hueco del ANCLA;
  //   · "la etiqueta ESTÁ y su importe NO SE PUDO LEER" ⇒ hueco de la LECTURA — impreso y
  //     ciego, que NO es "el documento no entregó totales" (la distinción `ciego`/`vacía` de
  //     `cobertura-declarada.mjs`, acá aplicada al pie);
  //   · "esta etiqueta no aparece en NINGUNA página" ⇒ el documento no la imprimió o el OCR se
  //     comió el renglón entero;
  //   · "aparecen todas y no forman bloque" ⇒ el guard de página/columna trabajando.
  // Confundirlos manda a curar lo que no está roto, y con motivo falso: es el defecto de los
  // recibos 0121, 0131 y 0206.
  const necesarias = ["saldo_anterior", "saldo_cierre", "cargos", "pagos"];
  const faltantes = necesarias.filter((k) => !vistas.has(k));
  if (faltantes.length) {
    const variantes = redaccionesDePieNoReconocidas(paginas).filter((v) => faltantes.includes(v.campo));
    if (variantes.length) {
      return {
        ok: false,
        motivo: "pie-con-redaccion-no-reconocida",
        faltantes,
        redacciones: variantes.map((v) => v.redaccion),
      };
    }
    // ¿el renglón del pie ESTÁ impreso con una redacción que el localizador SÍ lee, y lo que no
    // se pudo leer es su importe? `renglonesDePie` deriva de la MISMA lista, así que esto no
    // estrena una tercera definición de "dónde dice el pie".
    const impresos = renglonesDePie(paginas).filter((r) => faltantes.includes(r.campo));
    if (impresos.length) {
      return {
        ok: false,
        motivo: "importe-del-pie-ilegible",
        faltantes,
        ilegibles: [...new Set(impresos.map((r) => r.campo))].sort(),
        redacciones: [...new Set(impresos.map((r) => r.redaccion))],
      };
    }
    return { ok: false, motivo: "totales-incompletos", faltantes };
  }
  return { ok: false, motivo: "bloque-de-totales-no-formado" };
}

/**
 * SPEC-F2§B11 — LAS REDACCIONES DEL PIE, EN UNA SOLA LISTA.
 *
 * Es LA lista, no dos: los dos consumidores la leen entera y cada uno filtra por lo suyo.
 *   · el ALCANCE (`limiteDetalleSantanderCredito`) las usa TODAS — sólo le importa DÓNDE.
 *   · el DIAGNÓSTICO usa las que el localizador NO lee (`leElLocalizador: false`).
 * Escribirlas dos veces sería el defecto que este mismo recibo arregla, puesto de nuevo: dos
 * definiciones del mismo hecho se separan, y la que se queda atrás deja el alcance abierto.
 * Una redacción nueva se agrega ACÁ, una sola vez, y los dos caminos la ven.
 *
 * `leElLocalizador` NO es "esta redacción es mejor": es el HECHO de si
 * `localizarTotalesSantanderCredito` la lee — y desde el recibo 0207 es la única cosa que lo
 * decide, porque el localizador DERIVA su ancla de acá (`anclaDePie`) en vez de escribirla.
 *
 * ⚠ HASTA EL 0207 LAS DOS VARIANTES SIN `DE` ESTABAN EN `false`, y el motivo escrito era que
 * ensancharlas metería documentos TIPIFICADOS (recibo 0120: "el bloque sube a 17/17, siguen
 * cuadrando CERO y 10 entrarían tipificados"). Esa premisa la VACIÓ el recibo 0146: este perfil
 * declara `operandos_de_dos_bloques`, así que §B10 no tiene identidad que juzgar y
 * `descuadre-explicable` le está estructuralmente CERRADO — o el mes cuadra EXACTO, o no entra.
 * Con la puerta de lo tipificado cerrada, lo único que el ensanche puede producir es que un pie
 * que el documento SÍ imprime se pueda LEER, y que el CUADRE decida. AGENTS.md ya lo tenía
 * declarado como decisión pendiente del capitán; el capitán la pidió el 2026-09-24.
 *
 * Y NO ES UNA FORMA NUEVA EN EL REPO: el pie de hsbc se ancla `/(^| )total (de )?cargos/` desde
 * §H1 — el MISMO emisor-tipo de rótulo, la MISMA tolerancia, ya en producción.
 *
 * El flag SIGUE VIVO y es la puerta para la próxima variante: una redacción que se MIDA pero
 * todavía no se quiera dar por ancla se agrega con `leElLocalizador: false`, y el diagnóstico
 * (`redaccionesDePieNoReconocidas` ⇒ `pie-con-redaccion-no-reconocida`) vuelve a tener algo que
 * decir. Hoy no hay ninguna, así que ese motivo es INALCANZABLE — declarado, no disimulado, y
 * medido por test (como `se_abre` en 0170 y `no-confiable` en 0177).
 */
export const REDACCIONES_DE_PIE = [
  { campo: "cargos", redaccion: "TOTAL DE CARGOS", re: /^total de cargos\b/, leElLocalizador: true },
  { campo: "pagos", redaccion: "TOTAL DE ABONOS", re: /^total de abonos\b/, leElLocalizador: true },
  { campo: "cargos", redaccion: "TOTAL CARGOS", re: /^total cargos\b/, leElLocalizador: true },
  { campo: "pagos", redaccion: "TOTAL ABONOS", re: /^total abonos\b/, leElLocalizador: true },
];

/**
 * SPEC-F2§B11 — el ANCLA de un campo del pie, DERIVADA de `REDACCIONES_DE_PIE` (recibo 0207).
 *
 * POR QUÉ SE DERIVA Y NO SE ESCRIBE. `REDACCIONES_DE_PIE` se creó para ser LA lista, y el
 * localizador se quedó afuera con su propia copia (`/^total de cargos/` a mano): dos
 * definiciones del mismo hecho, y la que se quedó atrás fue justo la que LEE el pie, así que el
 * alcance lo encontraba y el extractor decía que no existía. Derivarla es lo que impide que una
 * redacción nueva se agregue en un sitio y falte en el otro.
 *
 * La alternancia conserva el `^` de cada entrada: el ancla sigue diciendo "el renglón EMPIEZA
 * con", que es lo que distingue el pie de un renglón de leyenda que lo nombre por dentro.
 *
 * FAIL-CLOSED SIN REDACCIONES: se devuelve `/(?!)/`, que no matchea NADA — jamás `null` (el
 * ancla se le pasa a `re.test()` y un nulo ahí revienta la corrida) y jamás algo más laxo. Con
 * un ancla que no matchea, el campo queda FALTANTE y el documento se rechaza NOMBRADO, que es
 * lo correcto: "ninguna redacción de este campo es ancla" no autoriza a leer el pie de otra
 * manera.
 *
 * @param {string} campo  `"cargos"` | `"pagos"`
 * @returns {RegExp}
 */
function anclaDePie(campo) {
  const fuentes = REDACCIONES_DE_PIE
    .filter((v) => v.campo === campo && v.leElLocalizador)
    .map((v) => `(?:${v.re.source})`);
  return fuentes.length ? new RegExp(fuentes.join("|")) : /(?!)/;
}

/**
 * SPEC-F2§B11 — ¿el documento IMPRIMIÓ su pie con una redacción que el ancla no reconoce?
 *
 * POR QUÉ EXISTE. El ancla es `/^total de cargos/`, y MEDIDO sobre los estados reales hay
 * documentos que imprimen `TOTAL CARGOS`, sin el `DE`. Hasta hoy ésos salían con
 * `totales-incompletos`, que AFIRMA que el estado no entregó totales usables — y con esa
 * afirmación el CLI manda a revisar el `--file` y el `--perfil`, **que en estos documentos son
 * los correctos**. Es la misma clase de defecto que el recibo 0121: un motivo falso, emitido con
 * confianza, que manda a buscar el problema donde no está.
 *
 * ESTO NO ES UN ANCLA Y NO HABILITA NADA — y ésa es la propiedad que lo vuelve seguro. Reconocer
 * una redacción acá deja `ok:false` igual, así que NINGÚN documento nuevo entra por este camino:
 * cambia el MOTIVO del rechazo, jamás el rechazo.
 *
 * ⚠ ENMENDADO POR EL RECIBO 0207, y lo que cae es su ÚLTIMO párrafo, no su función. Decía que
 * ensanchar el ancla de verdad está "MEDIDO y RECHAZADO (recibo 0120)" porque metería 10 estados
 * TIPIFICADOS. Esa premisa la vació el recibo 0146 (`operandos_de_dos_bloques` le cierra a este
 * perfil la puerta de `descuadre-explicable`), el capitán pidió el ensanche el 2026-09-24, y hoy
 * las cuatro redacciones son ancla. Consecuencia DIRECTA: `leElLocalizador` no tiene ni una
 * entrada en `false`, así que esta función devuelve `[]` para todo documento y el motivo
 * `pie-con-redaccion-no-reconocida` es INALCANZABLE hoy. Se conserva —con su glosa— porque es la
 * puerta de la PRÓXIMA variante: una redacción medida que todavía no se quiera dar por ancla se
 * agrega con el flag en `false` y esto vuelve a hablar. Inalcanzable-hoy DECLARADO y con test,
 * como `se_abre` en 0170 y `no-confiable` en 0177.
 *
 * Lo que sí quedó vivo y con caso REAL es su hermano: `importe-del-pie-ilegible`, para cuando la
 * etiqueta está impresa con una redacción que el localizador SÍ lee y lo que no se pudo leer es
 * su importe. Ver el bloque de los CUATRO motivos en `localizarTotalesSantanderCredito`.
 *
 * La etiqueta que se devuelve es BOILERPLATE BANCARIO — la misma clase de dato que
 * `etiquetasTotales` y que el `encabezado` de `msi.mjs:67`, que el repo ya declara explícitamente
 * que no es información personal. No viaja ni un importe.
 *
 * @returns {Array<{campo:string, redaccion:string}>} vacío si no se halló ninguna variante
 */
export function redaccionesDePieNoReconocidas(paginas) {
  const halladas = [];
  for (const pg of paginas) {
    for (const fila of agruparFilas(pg.palabras)) {
      const t = normalizarTexto(fila.map((w) => w.texto).join(" "))
        .replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
      for (const v of REDACCIONES_DE_PIE) {
        if (v.leElLocalizador) continue; // ésa el localizador ya la lee: no es un hueco del ancla
        if (halladas.some((h) => h.campo === v.campo)) continue;
        if (v.re.test(t)) halladas.push({ campo: v.campo, redaccion: v.redaccion });
      }
    }
  }
  return halladas;
}

/**
 * SPEC-F2§B11 — TODOS los renglones de PIE que el documento imprime, con su POSICIÓN.
 *
 * POR QUÉ EXISTE, y qué pregunta contesta que ninguna de las otras dos contesta.
 * `limiteDetalleSantanderCredito` devuelve el PRIMERO y se detiene —es todo lo que el alcance
 * necesita— y `redaccionesDePieNoReconocidas` devuelve UNA por campo y sin posición. Ninguna
 * puede decir CUÁNTOS hay. El comentario de `limiteDeDetalle` dice, textual, que un estado puede
 * traer más de un pie; si los trae, el alcance corta en el primero y las filas de la segunda
 * sección salen como `fuera-del-detalle-cuadrable` — un rechazo NOMBRADO, sí, pero que nadie
 * lee como "a `cargos` le faltan filas". Es la medición (a) del recibo 0146 §4.
 *
 * DERIVA DE `REDACCIONES_DE_PIE`, la misma lista. Escribir las redacciones por segunda vez sería
 * el defecto que esa lista existe para no tener: dos definiciones del mismo hecho se separan, y
 * la que se queda atrás cuenta de menos justo donde hay que contar.
 *
 * NO REEMPLAZA A NINGUNA DE LAS DOS, a propósito: este encargo MIDE y no toca al lector. La
 * normalización del renglón queda entonces escrita TRES veces en este archivo, y eso está
 * declarado, no disimulado — lo que impide que se separen es el test que exige que el PRIMERO
 * de esta lista sea exactamente lo que `limiteDetalleSantanderCredito` devuelve. Consolidarlas
 * es un acto aparte, del lado del lector.
 *
 * LEAK-SAFE POR CONSTRUCCIÓN: `redaccion` es un literal de `REDACCIONES_DE_PIE` (nuestro), no
 * texto leído del documento. No sale ni un importe ni un token.
 *
 * @returns {Array<{pagina:number, fila:number, campo:string, redaccion:string,
 *                  leElLocalizador:boolean}>} en orden de documento.
 */
export function renglonesDePie(paginas) {
  const out = [];
  for (const pg of paginas || []) {
    const filas = agruparFilas(pg.palabras);
    for (let i = 0; i < filas.length; i++) {
      const t = normalizarTexto(filas[i].map((w) => w.texto).join(" "))
        .replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
      for (const v of REDACCIONES_DE_PIE) {
        if (v.re.test(t)) {
          out.push({
            pagina: pg.numero, fila: i,
            campo: v.campo, redaccion: v.redaccion, leElLocalizador: v.leElLocalizador,
          });
        }
      }
    }
  }
  return out;
}

export function extraerTotales(paginas, perfil = PERFILES.generico) {
  if (perfil.formaTotales === "tabla") return extraerTotalesTabla(paginas, perfil);
  if (perfil.formaTotales === "bbva") return extraerTotalesBBVA(paginas);
  if (perfil.formaTotales === "santander-débito") return extraerTotalesSantanderDebito(paginas);
  if (perfil.formaTotales === "hsbc") return extraerTotalesHSBC(paginas);
  if (perfil.formaTotales === "santander-crédito") return extraerTotalesSantanderCredito(paginas);
  if (!perfil.etiquetasTotales) {
    return { verificable: false, motivo: "perfil-sin-etiquetas-de-totales" };
  }
  const encontrados = {};
  paginas.forEach((pg) => {
    agruparFilas(pg.palabras).forEach((fila) => {
      const tokens = fila.map((w) => w.texto);
      const texto = tokens.join(" ").toLowerCase();
      for (const [clave, re] of Object.entries(perfil.etiquetasTotales)) {
        if (encontrados[clave] != null) continue;
        if (!re.test(texto)) continue;
        for (let i = tokens.length - 1; i >= 0; i--) {
          const c = parseImporteACentavos(tokens[i]);
          if (c !== null) { encontrados[clave] = c; break; }
        }
      }
    });
  });
  const faltantes = Object.keys(perfil.etiquetasTotales).filter((k) => encontrados[k] == null);
  if (faltantes.length) return { verificable: false, motivo: "totales-incompletos", faltantes };
  return { verificable: true, ...encontrados };
}

/**
 * LA verificación que el CSV de actividad nunca da: la suma de lo extraído contra lo que el
 * documento DECLARA. Tres estados, igual que `reconciliar`: OK · descuadre · NO-VERIFICABLE.
 */
export function verificarContraTotales(filas, totales, tolerancia = 0) {
  if (!totales || !totales.verificable) {
    return { verificable: false, motivo: totales?.motivo || "sin-totales" };
  }
  const suma = filas.reduce((a, f) => a + f.monto_centavos, 0);
  const declarado = (totales.cargos ?? 0) * -1 + (totales.pagos ?? 0);
  const delta = suma - declarado;
  return {
    verificable: true,
    ok: Math.abs(delta) <= tolerancia,
    // dirección y magnitud relativa; el CLI decide si imprime el delta (opt-in --montos)
    direccion: delta === 0 ? "cuadra" : delta > 0 ? "sobra" : "falta",
    delta_centavos: delta,
    n: filas.length,
  };
}
