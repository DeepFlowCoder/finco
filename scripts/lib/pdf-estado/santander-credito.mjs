// pdf-estado/santander-credito — perfil de Santander crédito: fila, fecha y geometría.

// SPEC-F2§B11-SIGNO — el signo que el banco imprime en la celda de cada renglón. La celda la dibuja
// la tabla y el glifo lo lee la capa estructural: el lector sólo pregunta qué hay ahí.
import { signoDeFila } from "../celda-de-signo.mjs";
import { TOL_ALINEACION } from "../pdf-rayas.mjs";
// SPEC-F2§B11-GEO — la tabla que el documento DIBUJA. La dependencia va en UN solo sentido: el
// lector conoce la geometría, la geometría no conoce el lector (no sabe qué es una fecha ni un
// importe, y por eso no puede filtrarse contenido por ahí).
import { mismaFirmaDeColumnas } from "../rejilla.mjs";
import { MIN_FECHADAS_EN_REJILLA, columnaDeLaFila, estructuraInferida, importesEnLaColumna, rejillasDelDocumento } from "./estructura.mjs";
import { MES_BBVA, parseFechaBBVA } from "./fechas.mjs";
import { agruparFilas } from "./paginas.mjs";
import { cierreSobreRaya, reunirPiezaDeArriba } from "./reparaciones.mjs";
import { REDACCIONES_DE_PIE } from "./santander-credito-pie.mjs";
import { RE_IMPORTE, formaToken, normalizarTexto, parseImporteACentavos } from "./tokens.mjs";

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
export const SANTANDER_CREDITO = {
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
};
