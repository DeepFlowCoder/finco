// pdf-estado/santander-credito-pie — perfil de Santander crédito: el pie y sus totales.

// SPEC-F2§H1 — la banda de unas filas, con su margen. Vive en `ocr-regiones` (PURO, sin
// dependencias) porque es la unidad que consume `combinarPorRegion`; acá se usa para que las
// bandas que declaran los perfiles se midan con la MISMA regla que después las combina.
import { bandaDeFilas } from "../ocr-regiones.mjs";
import { agruparFilas } from "./paginas.mjs";
import { MARGEN_BANDA_BLOQUE, TOL_COLUMNA_TOTALES, importeTrasEtiqueta } from "./pie-comun.mjs";
import { normalizarTexto } from "./tokens.mjs";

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
 * normalización del renglón queda entonces escrita TRES veces (en este archivo y en `santander-credito.mjs`), y eso está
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
