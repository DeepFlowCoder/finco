// doble-lectura — un SEGUNDO lector pasa por las filas que la cadena acusó, y el CUADRE del
// propio documento arbitra.
//
// EL HUECO QUE CIERRA. Hasta hoy, cuando el OCR leía mal el importe de una fila del detalle, el
// repo tenía UNA sola opinión sobre esa fila y ninguna forma de contrastarla. El mes se quedaba
// fuera entero, y la única salida era que alguien mirara el papel. Dos lectores independientes
// que discrepan en una fila es una señal enorme, y no existía.
//
// ─── QUÉ SEGUNDO LECTOR ─────────────────────────────────────────────────────────────────────
// El que el repo YA tiene medido: **otra configuración de segmentación de tesseract sobre el
// MISMO ráster**. No es una elección de comodidad, es la que tiene evidencia detrás:
//   · recibo 0119 (hsbc, 8 estados): `--psm 6` arma el bloque de totales y ROMPE el desglose;
//     `--psm 11` lee el desglose y DESTRUYE el bloque, en los 8.
//   · recibo 0120 (santander-débito, 10 estados): los papeles salen AL REVÉS, y sólo `psm 6`
//     pierde el importe del `SALDO FINAL` en 2 de 10.
// O sea: está MEDIDO que estas dos lecturas discrepan sobre documentos reales de estos emisores,
// y que ninguna gana en todas las regiones. Eso es exactamente lo que se le pide a un segundo
// lector: que se equivoque en OTRO lado. Un segundo lector que fallara igual que el primero no
// aportaría una segunda opinión, sino la misma dos veces.
//
// El ráster NO se vuelve a generar: la segunda lectura corre sobre el MISMO render, que es
// además lo que hace comparables las coordenadas — la condición para poder emparejar filas por
// su banda. Es el mismo principio de `ocr-regiones.mjs`, con otro fin.
//
// ─── SOBRE QUÉ FILAS ────────────────────────────────────────────────────────────────────────
// SÓLO las que `acusarPorCadena` señaló. Comparar el documento entero sería caro (es otro
// tesseract completo) y sobre todo RUIDOSO: dos lecturas de una página difieren en decenas de
// tokens que no cambian ningún número, y ese ruido enterraría la señal. La cadena de saldo ya
// hizo el trabajo de localizar; esto sólo va a mirar donde ella apuntó.
//
// ─── QUÉ CUENTA COMO ACUERDO Y QUÉ COMO DISCREPANCIA ────────────────────────────────────────
// Acuerdo = los dos lectores devuelven EL MISMO importe para esa fila. Discrepancia = devuelven
// importes distintos. Y el tercer desenlace, que no es ninguno de los dos: `sin-lectura` — el
// segundo lector no pudo decir nada de esa fila (no encontró la banda, encontró dos, la fila
// dejó de parecer un movimiento). `sin-lectura` NO es acuerdo: contarlo como tal sería leer un
// silencio como una confirmación, que es el error de siempre.
//
// ─── QUIÉN GANA UNA DISCREPANCIA: NADIE. GANA EL DOCUMENTO ──────────────────────────────────
// Ésta es la decisión central del módulo. Dos lectores no VOTAN —con dos no hay mayoría, y una
// mayoría no es evidencia—: PROPONEN. Lo que decide es el CUADRE contra los totales que el
// propio estado imprime, que es el juez que este repo ya usa para todo lo demás.
//
//   1. donde discrepan, se toma el valor del SEGUNDO lector como PROPUESTA;
//   2. se aplican TODAS las propuestas y se re-corre `verificarContraTotales`;
//   3. sólo si el mes cuadra **EXACTO** la lectura combinada se acepta;
//   4. y ADEMÁS los DOS LADOS de la composición tienen que cerrar — ver abajo.
//
// TODO O NADA: si después de aplicarlas el mes sigue sin cuadrar, no se aplica NINGUNA. Una
// sustitución parcial que no cierra es exactamente una mentira plausible más — un número
// cambiado por otro número sin confirmar, con aspecto de arreglo.
//
// ─── POR QUÉ EL NETO NO ALCANZA COMO OBJETIVO (recibo 0126) ──────────────────────────────────
// `verificarContraTotales` mide un NETO: Σ de los montos contra `−cargos + pagos`. Dos errores
// IGUALES Y OPUESTOS —uno en los cargos, otro en los pagos— se cancelan y ese neto sale CERO.
// MEDIDO el 2026-09-08 sobre un mes real: con las correcciones aplicadas el árbitro respondía
// `resuelto`, el veredicto de ingesta salía `ok` y el mes ENTRABA, mientras el sub-chequeo de
// composición seguía diciendo que los dos lados estaban cortos. La señal ya existía y estaba
// impresa; lo que faltaba era que el árbitro la ESCUCHARA.
//
// Y acá pesa distinto que en cualquier otro lado del repo, porque esto es, por diseño, un
// mecanismo que CAMBIA MONTOS HASTA QUE EL OBJETIVO CIERRE. Un optimizador contra un objetivo
// necesita que el objetivo sea más estrecho que la cosa que se quiere garantizar. El listón de
// este módulo ya era más alto que el de la ingesta en TOLERANCIA (cero); ahora también lo es en
// QUÉ CANTIDAD SE MIDE.
//
// Sigue siendo estrictamente más restrictivo: este guard sólo puede NEGAR una sustitución, y una
// sustitución negada deja el mes exactamente donde estaba sin el carril. No hay ninguna ruta por
// la que pueda bloquear un mes que hoy entra por su cuenta — un mes sano ni siquiera llega acá
// (el CLI exige un descuadre para admitir una propuesta).
// EL LISTÓN ES MÁS ALTO QUE EL DE LA INGESTA, A PROPÓSITO. La tolerancia de arbitraje es CERO,
// escrita acá y no tomada del perfil. `perfil.tolerancia_centavos` NO se toca, NO se lee y NO
// se afloja: lo que este módulo puede dejar entrar es un subconjunto ESTRICTO de lo que ya
// entraba. Un mecanismo que propone correcciones no puede además relajar al juez que las
// verifica.
//
// PURO: sin disco, sin binarios, sin base. Recibe páginas ya leídas. LEAK-SAFE hacia afuera:
// las líneas de reporte llevan referencias de fila, motivos y conteos; los importes viven
// dentro de las estructuras que van al ledger, jamás en el texto que este módulo emite.

import { agruparFilas, verificarContraTotales } from "./pdf-estado.mjs";
import { subChequeoComposicion, ladosDelSubChequeo } from "./movimientos-composicion.mjs";
import { compararRefs } from "./filas-sospechosas.mjs";

/**
 * Cuánto se ensancha la banda de una fila para buscarla en la otra lectura.
 *
 * Es la MISMA tolerancia con la que `agruparFilas` decide que dos palabras están en el mismo
 * renglón (3.0 pt) — un número que el repo ya midió, no uno nuevo. La misma fila impresa NO
 * cae en la misma `y` en dos lecturas: cada una arma sus líneas por su cuenta (ver la cabecera
 * de `ocr-tsv`). Sin nada de margen, una deriva chica deja la fila sin pareja; con demasiado,
 * el renglón vecino entra también y el emparejamiento se vuelve ambiguo. Cuando pasa lo
 * segundo NO se desempata: se declara `banda-ambigua` y esa fila se queda sin segunda opinión.
 */
export const MARGEN_BANDA_FILA = 3.0;

/** La tolerancia con la que se juzga la lectura combinada. CERO, y no sale del perfil. */
export const TOLERANCIA_ARBITRAJE = 0;

/**
 * Los motivos con los que el árbitro niega POR COMPOSICIÓN. Lista nombrada y en un solo lugar
 * porque el CLI la necesita para no redactar ese rechazo con el mensaje del descuadre: dos copias
 * de "cuáles son estos motivos" se separan, y la que se queda atrás manda al capitán a reteclear
 * importes que están bien.
 */
export const COMPOSICION_NO_CIERRA = new Set(["composicion-no-cuadra-por-lados", "composicion-sin-total-por-lado"]);

/**
 * §DL-orden — cuándo el fracaso de la DOBLE LECTURA se SALTEA y cuándo RECHAZA.
 *
 * El resultado de `segundaLecturaDeSospechosas` puede fallar por varias razones, y no todas
 * valen lo mismo para el carril entero. `sin-filas-que-releer` NO es un error del pipeline:
 * es una etapa que no tiene trabajo — la cadena no acusó ningún monto sospechoso, así que no
 * hay fila sobre la que pedir una segunda opinión. Abortar ahí mataba las etapas que vienen
 * DESPUÉS —el tercer lector y, sobre todo, la reconstrucción de una fila PERDIDA (§DL-R)—,
 * que SÍ pueden cerrar el mes. Medido: un mes con fila perdida y sin montos sospechosos cuadra
 * con `--reconstruir` solo y era RECHAZADO por la invocación combinada.
 *
 * Los demás motivos siguen rechazando: sin `--ocr` el segundo lector sería el mismo, y sin
 * configuración alternativa no hay segunda opinión que ofrecer — simular que la hay es el
 * error de siempre.
 *
 * @param {{ok:boolean, motivo?:string}} resultado  lo que devolvió `segundaLecturaDeSospechosas`
 * @returns {boolean}  true ⇒ saltar la etapa (continuar el carril); false ⇒ rechazar/continuar
 */
export function dobleLecturaSalteable(resultado) {
  return !!(resultado && resultado.ok === false && resultado.motivo === "sin-filas-que-releer");
}

/**
 * Lo que el SEGUNDO lector lee en cada fila acusada.
 *
 * @param {Array<{numero:number, palabras:Array}>} paginas2  la segunda lectura del documento
 * @param {object} opts
 * @param {Array<{ref:string, pagina:number, y0:number, y1:number}>} opts.localizadores
 *        dónde cae cada fila acusada según el PRIMER lector.
 * @param {object} opts.perfil  el MISMO perfil. Se recalibra sobre `paginas2` — las columnas
 *        son un hecho del documento LEÍDO, y la segunda lectura es otra lectura: reusar la
 *        calibración de la primera sería aplicar coordenadas de un mapa a otro territorio.
 * @returns {{ok:true, lecturas:Map<string,{centavos:number|null, motivo:string|null}>}
 *          | {ok:false, motivo:string}}
 */
export function leerAcusadasEn(paginas2, { localizadores = [], perfil, margen = MARGEN_BANDA_FILA } = {}) {
  if (!perfil || typeof perfil.esMovimiento !== "function") {
    return { ok: false, motivo: "perfil-sin-lector-de-movimientos" };
  }
  let ctx = null;
  if (typeof perfil.calibrar === "function") {
    const cal = perfil.calibrar(paginas2);
    if (!cal || cal.ok !== true) return { ok: false, motivo: `segunda-lectura-sin-calibrar:${cal?.motivo || "?"}` };
    ctx = cal;
  }
  const porPagina = new Map();
  for (const pg of paginas2 || []) porPagina.set(pg.numero, agruparFilas(pg.palabras));

  const lecturas = new Map();
  for (const loc of localizadores) {
    const filas = porPagina.get(loc.pagina);
    if (!filas) { lecturas.set(loc.ref, { centavos: null, motivo: "pagina-ausente" }); continue; }
    const y0 = loc.y0 - margen, y1 = loc.y1 + margen;
    const candidatas = filas.filter((f) => {
      const ys = f.map((w) => w.y).filter((y) => Number.isFinite(y));
      if (!ys.length) return false;
      return Math.min(...ys) <= y1 && Math.max(...ys) >= y0;
    });
    if (candidatas.length === 0) { lecturas.set(loc.ref, { centavos: null, motivo: "banda-vacia" }); continue; }
    if (candidatas.length > 1) { lecturas.set(loc.ref, { centavos: null, motivo: "banda-ambigua" }); continue; }
    const fila = candidatas[0];
    const tokens = fila.map((w) => w.texto);
    if (!perfil.esMovimiento(tokens)) { lecturas.set(loc.ref, { centavos: null, motivo: "no-es-movimiento" }); continue; }
    const c = typeof perfil.leerCentavos === "function" ? perfil.leerCentavos(tokens, fila, ctx) : null;
    if (c === null || !Number.isFinite(c)) { lecturas.set(loc.ref, { centavos: null, motivo: "importe-no-parseable" }); continue; }
    lecturas.set(loc.ref, { centavos: c, motivo: null });
  }
  return { ok: true, lecturas };
}

/**
 * Compara las dos lecturas fila por fila.
 *
 * @param {Array<{ref:string, monto_centavos:number}>} filas1  lo que leyó el PRIMER lector
 * @param {Map<string,{centavos:number|null, motivo:string|null}>} lecturas2
 * @param {Array<string>} refs  las filas acusadas (el único alcance de la comparación)
 * @returns {{acuerdos:string[], discrepancias:Array<{ref,c1,c2}>, sinLectura:Array<{ref,motivo}>}}
 */
export function compararLecturas(filas1, lecturas2, refs) {
  const porRef = new Map((filas1 || []).map((f) => [f.ref, f]));
  const acuerdos = [], discrepancias = [], sinLectura = [];
  for (const ref of refs || []) {
    const f = porRef.get(ref);
    const l = lecturas2 instanceof Map ? lecturas2.get(ref) : (lecturas2 || {})[ref];
    if (!f) { sinLectura.push({ ref, motivo: "fila-ausente-en-la-primera" }); continue; }
    if (!l || l.centavos === null) { sinLectura.push({ ref, motivo: l?.motivo || "sin-segunda-lectura" }); continue; }
    if (l.centavos === f.monto_centavos) acuerdos.push(ref);
    else discrepancias.push({ ref, c1: f.monto_centavos, c2: l.centavos });
  }
  return { acuerdos, discrepancias, sinLectura };
}

/**
 * EL ÁRBITRO. Aplica TODAS las propuestas y le pregunta al documento si ahora cuadra.
 *
 * Es la única puerta por la que el conjunto de movimientos puede cambiar antes de entrar al
 * ledger, y la usan TODOS los caminos: la doble lectura (propuestas de la máquina), el carril de
 * corrección (propuestas del capitán), la cadena como tercer lector, y —§DL-R— la RECONSTRUCCIÓN
 * de una fila perdida, que no cambia un monto sino que AGREGA un renglón. Una segunda puerta se
 * separaría de ésta, y la que quedara atrás sería la que un día deja pasar algo.
 *
 * UNA REINSTALACIÓN NO ES UNA PROPUESTA MÁS BARATA. Pasa por el mismo cuadre exacto y los mismos
 * DOS LADOS de la composición, y encima tiene su propia evidencia de que ahí falta un renglón:
 * su ref tiene que estar entre los `huecos` —las filas que el EXTRACTOR reportó como perdidas—
 * igual que una propuesta tiene que estar entre las `acusadas`. Agregar una fila que nadie
 * reportó como perdida sería la herramienta inventando un movimiento.
 *
 * @param {object} o
 * @param {Array<{ref:string, monto_centavos:number}>} o.filas   las del primer lector
 * @param {Array<{ref:string, centavos:number, por:string}>} o.propuestas
 * @param {Array<object>} [o.reinstalaciones]  filas COMPLETAS a reinstalar (§DL-R)
 * @param {Array<string>} o.acusadas  las únicas filas sobre las que se admite una propuesta
 * @param {Array<string>} [o.huecos]  las únicas refs sobre las que se admite una reinstalación
 * @param {object} o.totales          el bloque del propio documento
 * @returns {{resuelto:boolean, motivo?:string, filas?:Array, aplicadas?:Array, reinstaladas?:Array, cuadre?:object}}
 */
export function arbitrarPorElCuadre({ filas, propuestas = [], reinstalaciones = [], acusadas = [], huecos = [], totales } = {}) {
  if (!propuestas.length && !reinstalaciones.length) return { resuelto: false, motivo: "sin-propuestas" };
  const acusadasSet = new Set(acusadas);
  const vistas = new Set();
  for (const p of propuestas) {
    // Una propuesta sobre una fila que NADIE acusó es la herramienta editando un dato del que
    // no tiene evidencia. Se rechaza aunque el resultado cuadrara: cuadrar por casualidad tras
    // tocar una fila sana es la peor forma de pasar.
    if (!acusadasSet.has(p.ref)) return { resuelto: false, motivo: "propuesta-fuera-de-las-acusadas", ref: p.ref };
    // Dos deciden sobre la misma fila (la máquina y el capitán, o dos líneas del capitán): no
    // se elige uno en silencio.
    if (vistas.has(p.ref)) return { resuelto: false, motivo: "propuesta-en-conflicto", ref: p.ref };
    vistas.add(p.ref);
    if (!Number.isFinite(p.centavos)) return { resuelto: false, motivo: "propuesta-no-numerica", ref: p.ref };
  }
  const porRef = new Map(propuestas.map((p) => [p.ref, p]));
  const conocidas = new Set((filas || []).map((f) => f.ref));
  for (const p of propuestas) {
    if (!conocidas.has(p.ref)) return { resuelto: false, motivo: "fila-inexistente", ref: p.ref };
  }
  // §DL-R — las REINSTALACIONES, con sus propias puertas. Mismo tono que las propuestas: la
  // evidencia primero, el cuadre después.
  const huecosSet = new Set(huecos);
  const vistasR = new Set();
  for (const x of reinstalaciones) {
    if (!huecosSet.has(x.ref)) return { resuelto: false, motivo: "reinstalacion-fuera-de-los-huecos", ref: x.ref };
    if (vistasR.has(x.ref)) return { resuelto: false, motivo: "reinstalacion-en-conflicto", ref: x.ref };
    vistasR.add(x.ref);
    // Reinstalar un renglón que ya está lo duplicaría, y un movimiento duplicado es peor que uno
    // ausente: el ausente se ve en el cuadre, el duplicado se lee como dos gastos.
    if (conocidas.has(x.ref)) return { resuelto: false, motivo: "reinstalacion-de-fila-presente", ref: x.ref };
    if (vistas.has(x.ref)) return { resuelto: false, motivo: "reinstalacion-en-conflicto", ref: x.ref };
    if (!Number.isFinite(x.monto_centavos) || x.monto_centavos === 0) {
      return { resuelto: false, motivo: "reinstalacion-sin-importe", ref: x.ref };
    }
    if (typeof x.fecha !== "string" || !x.fecha || typeof x.descripcion !== "string" || x.descripcion.trim() === "") {
      return { resuelto: false, motivo: "reinstalacion-sin-fila", ref: x.ref };
    }
  }
  const corregidas = (filas || []).map((f) => {
    const p = porRef.get(f.ref);
    return p ? { ...f, monto_centavos: p.centavos, corregida_por: p.por } : f;
  });
  // Las reinstaladas van EN SU LUGAR del documento, no al final: el `ordinal` del ledger es el
  // índice en esta lista, y una fila del medio archivada al final se lee como el último
  // movimiento del mes. Se INSERTA cada una por su referencia en vez de reordenar la lista
  // entera: el orden de las filas ya leídas es un hecho del extractor (amex concatena sus
  // créditos sin día al final a propósito) y este carril no tiene por qué tocarlo.
  for (const x of reinstalaciones) {
    let i = corregidas.length;
    for (let k = 0; k < corregidas.length; k++) {
      if (compararRefs(x.ref, corregidas[k].ref) < 0) { i = k; break; }
    }
    corregidas.splice(i, 0, x);
  }
  // TOLERANCIA CERO, escrita acá. El perfil no participa: ver la cabecera.
  const cuadre = verificarContraTotales(corregidas, totales, TOLERANCIA_ARBITRAJE);
  if (!cuadre.verificable) return { resuelto: false, motivo: "cuadre-no-verificable", cuadre };
  if (!cuadre.ok || cuadre.delta_centavos !== 0) return { resuelto: false, motivo: "sigue-sin-cuadrar", cuadre };
  // EL NETO YA CERRÓ. Falta la otra mitad: que cierre CADA LADO. Con el neto en cero los dos
  // residuos son iguales, así que un lado fuera implica al otro fuera por lo mismo — dos errores
  // que se cancelan. El sub-chequeo se re-corre sobre las filas CORREGIDAS: preguntarle por las
  // de antes sería juzgar una lectura que ya no existe.
  const composicion = subChequeoComposicion(corregidas, totales);
  const lados = ladosDelSubChequeo(composicion);
  if (!lados.ok) return { resuelto: false, motivo: lados.motivo, cuadre, composicion: lados };
  return {
    resuelto: true,
    filas: corregidas,
    aplicadas: propuestas.map((p) => ({ ref: p.ref, por: p.por })),
    reinstaladas: reinstalaciones.map((x) => ({ ref: x.ref, por: `${x.reconstruida_importe_por}+${x.reconstruida_resto_por}` })),
    cuadre,
    composicion: lados,
  };
}

export const GLOSAS_DE_DOBLE_LECTURA = {
  "sin-propuestas": "no hay nada que arbitrar: ninguna fila donde los dos lectores discrepen, y ninguna fila perdida que se pueda reconstruir. El mes sigue sin cuadrar por otra causa",
  "reinstalacion-fuera-de-los-huecos": "se quiso agregar una fila que el extractor NO reportó como perdida: eso no es reinstalar un renglón, es inventar un movimiento",
  "reinstalacion-en-conflicto": "dos actos distintos sobre la misma fila perdida; no se elige uno en silencio",
  "reinstalacion-de-fila-presente": "esa fila YA está entre los movimientos: reinstalarla la duplicaría, y un movimiento duplicado no se ve en ningún cuadre",
  "reinstalacion-sin-importe": "la reconstrucción no trae un importe usable (o trae cero, que no es un movimiento)",
  "reinstalacion-sin-fila": "la reconstrucción no trae la otra mitad —fecha y descripción— de la fila que se descartó",
  "propuesta-fuera-de-las-acusadas": "se propuso cambiar una fila que la cadena de saldo NO acusó: no hay evidencia de que esté mal",
  "propuesta-en-conflicto": "dos propuestas distintas sobre la misma fila; no se elige una en silencio",
  "propuesta-no-numerica": "la propuesta no trae un importe usable",
  "fila-inexistente": "esa referencia de fila no existe en lo que se extrajo",
  "cuadre-no-verificable": "sin bloque de totales no hay contra qué arbitrar",
  "sigue-sin-cuadrar": "con esas propuestas aplicadas el mes TAMPOCO cuadra contra los totales del propio estado: no se sustituye ninguna",
  "composicion-no-cuadra-por-lados": "el NETO cuadra exacto pero la COMPOSICIÓN no: los dos lados que el estado imprime por separado siguen fuera, por la misma cantidad y en el mismo sentido. Dos errores que se cancelan. Hay daño que estas correcciones NO explican",
  "composicion-sin-total-por-lado": "el estado no da uno de los dos totales por separado, así que la composición no se puede juzgar por lados: un neto en cero ahí no distingue 'cuadra' de 'los dos lados mal'",
  "perfil-sin-lector-de-movimientos": "el perfil no sabe leer una fila de este documento",
  "banda-vacia": "el segundo lector no encontró ninguna fila en esa banda",
  "banda-ambigua": "el segundo lector encontró más de una fila en esa banda: no se elige cuál",
  "no-es-movimiento": "lo que el segundo lector leyó ahí ya no parece un movimiento",
  "importe-no-parseable": "el segundo lector tampoco pudo leer el importe de esa fila",
  "pagina-ausente": "la segunda lectura no trae esa página",
  "fila-ausente-en-la-primera": "la referencia no está en la primera lectura",
  "sin-segunda-lectura": "el segundo lector no dijo nada de esa fila",
};

export function glosaDeDobleLectura(motivo) {
  const base = String(motivo || "").split(":")[0];
  return GLOSAS_DE_DOBLE_LECTURA[motivo] || GLOSAS_DE_DOBLE_LECTURA[base] || null;
}

/**
 * El reporte de la doble lectura, en texto. PURA y LEAK-SAFE: referencias, motivos y conteos.
 *
 * Lo que se imprime NO es "el OCR falló": es ESTA FILA · ESTOS DOS LECTORES · SI COINCIDEN O
 * NO. Los importes que cada uno leyó NO salen — la fila queda nombrada al renglón, que es lo
 * que hace falta para ir a mirarla, y el número sigue siendo del capitán.
 */
export function lineasDeDobleLectura({ comparacion, lector1, lector2 }) {
  const out = [`  doble lectura — lector 1: ${lector1} · lector 2: ${lector2}`];
  for (const ref of comparacion.acuerdos) out.push(`    ${ref}  ACUERDO      — los dos lectores leen lo mismo`);
  for (const d of comparacion.discrepancias) out.push(`    ${d.ref}  DISCREPANCIA — los dos lectores leen COSAS DISTINTAS en esta fila`);
  for (const s of comparacion.sinLectura) out.push(`    ${s.ref}  SIN LECTURA  [${s.motivo}] — ${glosaDeDobleLectura(s.motivo) || "el segundo lector no pudo opinar"} (NO cuenta como acuerdo)`);
  out.push(`    total: ${comparacion.acuerdos.length} acuerdo(s) · ${comparacion.discrepancias.length} discrepancia(s) · ${comparacion.sinLectura.length} sin lectura`);
  if (comparacion.discrepancias.length === 0 && comparacion.acuerdos.length > 0) {
    out.push("    los dos lectores COINCIDEN: la máquina no tiene una segunda opinión que ofrecer. Esto es lo que le llega al capitán.");
  }
  return out;
}

/**
 * El veredicto del árbitro, en texto. PURA y LEAK-SAFE.
 * Es de los DOS caminos —la doble lectura y el carril de corrección— porque el árbitro es uno
 * solo: `arbitrarPorElCuadre`. Dos redacciones se separan, y la que se queda atrás es la que un
 * día dice "listo" sobre algo que no cuadró.
 */
export function lineasDeArbitraje(arbitraje) {
  if (!arbitraje) return [];
  // Los dos lados se DICEN en los dos desenlaces. Un guard que sólo habla cuando muerde deja al
  // capitán sin saber que existe justo cuando lo dejó pasar. Direcciones y nada más: leak-safe.
  const lados = arbitraje.composicion
    ? `     lados de la composición: Σcargos-detalle=${arbitraje.composicion.cargos ?? "?"} · Σpagos-detalle=${arbitraje.composicion.pagos ?? "?"}`
    : null;
  const reinstaladas = arbitraje.reinstaladas || [];
  if (arbitraje.resuelto) {
    return [
      "  ⇒ ARBITRAJE: con las correcciones aplicadas el mes CUADRA EXACTO contra los totales que imprime el propio estado.",
      `     ${arbitraje.aplicadas.length} fila(s) corregida(s): ${arbitraje.aplicadas.map((a) => `${a.ref}←${a.por}`).join(", ") || "—"}`,
      // Una fila REINSTALADA se dice aparte de una corregida: no es el mismo acto, y un renglón
      // que antes no existía es lo que un lector futuro necesita poder distinguir.
      ...(reinstaladas.length
        ? [`     ${reinstaladas.length} fila(s) PERDIDA(s) reinstalada(s): ${reinstaladas.map((a) => `${a.ref}←${a.por}`).join(", ")}`]
        : []),
      ...(lados ? [`${lados} — los DOS cierran, no sólo el neto`] : []),
      `     (tolerancia del arbitraje = ${TOLERANCIA_ARBITRAJE}¢, escrita en el módulo: NO sale del perfil y NO afloja el cuadre de nadie)`,
    ];
  }
  const g = glosaDeDobleLectura(arbitraje.motivo);
  return [
    `  ⇒ ARBITRAJE: NO resuelto [${arbitraje.motivo}]${arbitraje.ref ? ` (${arbitraje.ref})` : ""}${g ? ` — ${g}` : ""}.`,
    ...(lados ? [lados] : []),
    "     CERO sustituciones: todo o nada. Una sustitución parcial que no cierra es otra mentira plausible.",
  ];
}
