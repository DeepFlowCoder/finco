// pdf-estado/estructura — estructura inferida de la tabla (ejes, rejillas).

import { TOL_ALINEACION } from "../pdf-rayas.mjs";
// SPEC-F2§B11-GEO — la tabla que el documento DIBUJA. La dependencia va en UN solo sentido: el
// lector conoce la geometría, la geometría no conoce el lector (no sabe qué es una fecha ni un
// importe, y por eso no puede filtrarse contenido por ahí).
import { MIN_RENGLONES_DE_REJILLA, rejillasDePagina } from "../rejilla.mjs";
import { HOLGURA_DE_COLUMNA, caeEnLaColumna, columnaLlamada, columnasDeEncabezado, encabezadoDeLaTabla } from "./columnas.mjs";
import { parseFechaBBVA } from "./fechas.mjs";
import { agruparFilas } from "./paginas.mjs";
import { formaToken } from "./tokens.mjs";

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
