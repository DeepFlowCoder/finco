// pdf-estado/hsbc — perfil de HSBC.

import { caeEnLaColumna, columnaLlamada, columnasDeEncabezado, encabezadoDeLaTabla } from "./columnas.mjs";
import { parseFechaBBVA, resolverFechasExplicitas } from "./fechas.mjs";
import { agruparFilas } from "./paginas.mjs";
import { MARGEN_BANDA_BLOQUE, TOL_COLUMNA_TOTALES, importeTrasEtiqueta } from "./pie-comun.mjs";
import { formaToken, normalizarTexto, parseImporteACentavos } from "./tokens.mjs";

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
export const HSBC = {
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
};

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
