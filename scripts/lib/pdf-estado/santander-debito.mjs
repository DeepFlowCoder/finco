// pdf-estado/santander-debito — perfil de Santander débito.

// SPEC-F2§H1 — la banda de unas filas, con su margen. Vive en `ocr-regiones` (PURO, sin
// dependencias) porque es la unidad que consume `combinarPorRegion`; acá se usa para que las
// bandas que declaran los perfiles se midan con la MISMA regla que después las combina.
import { bandaDeFilas } from "../ocr-regiones.mjs";
// SPEC-F1§A2 — la ECUACIÓN de cada convención de saldo vive UNA vez, en `veredicto-explicable`
// (PURO, sin imports: no hay ciclo). Acá la consume el bloque de `santander-débito` para
// corroborar una lectura recompuesta. Escribirla de nuevo sería la segunda definición del mismo
// hecho, y la que se queda atrás es la que un día acepta un bloque que no cierra.
import { ECUACIONES } from "../veredicto-explicable.mjs";
import { parseFechaBBVA } from "./fechas.mjs";
import { agruparFilas } from "./paginas.mjs";
import { MARGEN_BANDA_BLOQUE, TOL_COLUMNA_TOTALES, importeTrasEtiqueta, trasLaEtiqueta } from "./pie-comun.mjs";
import { reunirFilaPartida } from "./reparaciones.mjs";
import { formaToken, normalizarTexto, parseImporteACentavos } from "./tokens.mjs";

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
export const SANTANDER_DEBITO = {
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
};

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
