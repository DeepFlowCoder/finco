// pdf-estado/reparaciones — reparaciones de fila (partida, mitades, rayas).

import { horizontales } from "../pdf-rayas.mjs";
// SPEC-F2§B11-GEO — la tabla que el documento DIBUJA. La dependencia va en UN solo sentido: el
// lector conoce la geometría, la geometría no conoce el lector (no sabe qué es una fecha ni un
// importe, y por eso no puede filtrarse contenido por ahí).
import { FRACCION_DE_SOLAPE, dentroDeLaRejilla, fusionarColineales, rejillasDePagina } from "../rejilla.mjs";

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
