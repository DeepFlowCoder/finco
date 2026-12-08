// renglon-ausente — ¿CABE OTRO RENGLÓN entre las dos filas de un paso roto? La GEOMETRÍA del
// propio documento contesta lo que la cadena de saldo no puede (§DL, recibo 0216).
//
// ─── EL DEFECTO QUE CIERRA ───────────────────────────────────────────────────────────────────
// La cadena de saldo corrido ve un paso roto `saldo[B] − saldo[A] ≠ monto[B]` y tiene DOS
// explicaciones que la aritmética NO separa:
//
//   · el importe de B se LEYÓ MAL — el salto es el monto verdadero de B, y proponerlo es justo lo
//     que el tercer lector existe para hacer;
//   · entre A y B había un RENGLÓN que el extractor ni vio (sin `omitidas`, sin `perdidas`) — el
//     salto es `B + X`, y proponerlo FUNDE dos movimientos en uno.
//
// Cuando X está en la MISMA columna que B, la segunda pasa TODAS las puertas: el permiso de la
// cadena (los dos saldos corroborados), el guard de columna (el sentido no cambia), el cuadre
// EXACTO y los DOS lados de la composición. `sh ops/dev/corregir.sh auto` escribiría un renglón con
// el importe de dos movimientos y otro ausente, con exit 0. Un dato falso que pasa todos los
// jueces. Medido en memoria con las funciones reales y en la fixture
// `estado-santander-debito-ausente-sin-rastro.xhtml`.
//
// ─── LO QUE SEPARA LAS DOS HIPÓTESIS: UN RENGLÓN OCUPA LUGAR ─────────────────────────────────
// Un importe mal leído no cambia la página: A y B quedan a un renglón de distancia y no hay nada
// entre ellas que parezca un movimiento. Un renglón ausente SÍ deja huella en la página, de una
// de dos formas — y son las dos señales que este módulo mide:
//
//   1. TINTA DE MOVIMIENTO — entre A y B hay una banda que el lector no capturó y que trae lo que
//      sólo trae un movimiento: la FECHA al frente (el mismo `leerFecha` del perfil) o un IMPORTE
//      en una COLUMNA DE DINERO (depósito/retiro/saldo, leídas del encabezado del documento). Es la
//      forma del recibo 0214: la fila partida cuyas mitades no sobreviven al predicado.
//   2. RENGLÓN VACÍO — el OCR no devolvió ni una palabra de X, pero su lugar sigue ahí: el mayor
//      salto vertical entre A, las bandas de en medio y B vale ≥ 1.5 veces el paso típico del
//      documento. 1.5 no es la medición de hoy: es el punto MEDIO entre las dos hipótesis — sin
//      renglón ausente el salto vale UN paso, con uno ausente vale DOS.
//
// ⚠ UN IMPORTE EN LA DESCRIPCIÓN NO ES TINTA DE MOVIMIENTO, y está MEDIDO: sobre los estados
// reales de débito, las descripciones envueltas traen tokens con forma de importe (`TXT|IMPORTE`
// en su segunda banda) entre filas cuyo paso CIERRA. Contar cualquier importe acusaba a esos pasos
// sanos; contar sólo el que cae en una columna de dinero los deja en cero. La frontera es media
// separación de columna a la izquierda de la de depósito — derivada del encabezado, sin una `x`.
//
// ─── LA TERCERA SEÑAL QUE SE MIDIÓ Y NO SIRVE: EL ACUERDO DE LOS DOS LECTORES ────────────────
// «Si los dos lectores leen lo mismo, no es mala lectura» suena bien y es FALSO acá: el tercer
// lector existe PRECISAMENTE para el caso en que los dos lectores del ráster coinciden en el
// error (espejos, recibo 0127). Un veto por acuerdo bloquearía su caso de uso entero, y además
// exige `--ocr`, mientras la cadena corre también por la capa de texto. Ver el recibo.
//
// ─── LO QUE ESTA GEOMETRÍA NO VE, Y ES CIEGA, NO LIMPIA ──────────────────────────────────────
// El EXTREMO del bloque (la primera fila no tiene vecino de arriba en la página), el SALTO DE
// PÁGINA (no hay un paso típico que cruce dos páginas), un documento con menos de
// `MIN_PASOS_TIPICOS` pasos para estimar el paso típico, y un perfil sin columnas de dinero. En
// esos casos se devuelve `ciega` con el motivo, jamás `limpia`: «no se pudo mirar» no es «no hay
// nada». Qué se hace con una geometría ciega lo decide quien juzga (`filas-sospechosas`), no esto.
//
// PURO: sin disco, sin binarios, sin base. LEAK-SAFE: devuelve veredictos, motivos y refs; ni un
// importe, ni un texto del documento.

import { agruparFilas, formaToken } from "./pdf-estado.mjs";
import { compararRefs } from "./filas-sospechosas.mjs";

/** Cuántos pasos típicos vale el salto más grande antes de decir que ahí falta un renglón. */
export const UMBRAL_RENGLON_VACIO = 1.5;

/**
 * Cuántos pasos de OTRAS filas hacen falta para estimar el paso típico. Una mediana de tres
 * tolera uno anómalo; con menos, el paso que se está juzgando sería su propia vara.
 */
export const MIN_PASOS_TIPICOS = 3;

export const VEREDICTOS = new Set(["indicio", "ciega", "limpia"]);
export const EVIDENCIAS = new Set(["tinta-de-movimiento", "renglon-vacio"]);
export const CEGUERAS = new Set(["extremo-del-bloque", "salto-de-pagina", "sin-paso-tipico", "sin-columnas", "fila-sin-banda", "sin-geometria"]);

/**
 * ¿Cae este importe en una columna de DINERO? Las columnas son las del encabezado del propio
 * documento (`perfil.calibrar`): depósito < retiro < saldo. La frontera es media separación de
 * columna a la izquierda de la de depósito — lo que queda más a la izquierda es descripción.
 */
export function caeEnColumnaDeDinero(x2, cols) {
  if (!cols || !Number.isFinite(cols.deposito) || !Number.isFinite(cols.retiro)) return null;
  return x2 >= cols.deposito - (cols.retiro - cols.deposito) / 2;
}

function mediana(xs) {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Arma la geometría del detalle UNA vez y devuelve el juez de pasos.
 *
 * @param {Array<{numero:number, palabras:Array<{x,y,x2,texto}>}>} paginas  las MISMAS páginas de
 *        las que salieron las filas (la banda de una fila y la de la página tienen que ser del
 *        mismo mapa).
 * @param {object} o
 * @param {object} o.perfil  el del documento: sus columnas (`calibrar`) y su fecha (`leerFecha`).
 * @param {Array<{ref:string, pagina:number, y0:number|null, y1:number|null}>} o.filas  capturadas
 * @param {Array<{ref:string, pagina:number, y0:number|null, y1:number|null}>} [o.perdidas]  §DL-R:
 *        también son renglones del documento que el lector VIO; su tinta no es silenciosa.
 * @returns {{ juzgarPaso(izq:string|null, der:string|null): {veredicto:string, evidencia?:string, motivo?:string} }}
 */
export function geometriaDelDetalle(paginas, { perfil, filas = [], perdidas = [] } = {}) {
  let cols = null;
  if (perfil && typeof perfil.calibrar === "function") {
    const c = perfil.calibrar(paginas);
    if (c && c.ok === true && Number.isFinite(c.deposito) && Number.isFinite(c.retiro)) cols = c;
  }
  const leerFecha = perfil && typeof perfil.leerFecha === "function" ? (t) => perfil.leerFecha(t) : null;

  // Las bandas de cada página, con lo único que hace falta saber de ellas: dónde están y si traen
  // tinta de movimiento. Ni un texto sale de acá.
  const bandas = new Map();
  for (const pg of paginas || []) {
    bandas.set(pg.numero, agruparFilas(pg.palabras || []).map((f) => {
      const ys = f.map((w) => w.y).filter(Number.isFinite);
      const tokens = f.map((w) => w.texto);
      const abre = leerFecha ? !!leerFecha(tokens) : false;
      const enDinero = !!cols && f.some((w) => formaToken(w.texto) === "IMPORTE" && caeEnColumnaDeDinero(w.x2, cols));
      return { y0: Math.min(...ys), y1: Math.max(...ys), abre, enDinero };
    }));
  }

  const nodos = [...filas, ...perdidas]
    .filter((n) => n && Number.isFinite(n.y0) && Number.isFinite(n.y1) && Number.isFinite(n.pagina))
    .sort((a, b) => compararRefs(a.ref, b.ref));
  const porRef = new Map(nodos.map((n) => [n.ref, n]));

  const entreEnPagina = (pagina, desde, hasta) =>
    (bandas.get(pagina) || []).filter((b) => b.y0 > desde && b.y1 < hasta);

  // Los pasos TÍPICOS: filas adyacentes de la misma página sin NADA en medio. Su salto es un
  // renglón; la mediana es la vara del documento.
  const tipicos = [];
  for (let i = 1; i < nodos.length; i++) {
    const a = nodos[i - 1], b = nodos[i];
    if (a.pagina !== b.pagina) continue;
    if (entreEnPagina(a.pagina, a.y1, b.y0).length) continue;
    tipicos.push({ clave: `${a.ref}>${b.ref}`, salto: b.y0 - a.y1 });
  }

  function juzgarPaso(izq, der) {
    if (izq == null || der == null) return { veredicto: "ciega", motivo: "extremo-del-bloque" };
    const a = porRef.get(izq), b = porRef.get(der);
    if (!a || !b) return { veredicto: "ciega", motivo: "fila-sin-banda" };
    const mismaPagina = a.pagina === b.pagina;
    const enMedio = mismaPagina
      ? entreEnPagina(a.pagina, a.y1, b.y0)
      : [...entreEnPagina(a.pagina, a.y1, Infinity), ...entreEnPagina(b.pagina, -Infinity, b.y0)];
    // 1 · TINTA: evidencia positiva, y no depende del paso típico ni de la página. Una fecha al
    // frente se ve sin columnas; un importe de movimiento, no — sin columnas, ninguna banda con
    // importe se puede dar por descripción, así que la geometría queda CIEGA, no limpia.
    if (enMedio.some((x) => x.abre || x.enDinero)) return { veredicto: "indicio", evidencia: "tinta-de-movimiento" };
    if (!cols) return { veredicto: "ciega", motivo: "sin-columnas" };
    if (!mismaPagina) return { veredicto: "ciega", motivo: "salto-de-pagina" };
    // 2 · RENGLÓN VACÍO: el paso típico se estima con los OTROS pasos, nunca con el juzgado.
    const otros = tipicos.filter((p) => p.clave !== `${izq}>${der}`).map((p) => p.salto);
    if (otros.length < MIN_PASOS_TIPICOS) return { veredicto: "ciega", motivo: "sin-paso-tipico" };
    const paso = mediana(otros);
    if (!(paso > 0)) return { veredicto: "ciega", motivo: "sin-paso-tipico" };
    const tops = [a.y1, ...enMedio.map((x) => x.y0).sort((p, q) => p - q), b.y0];
    let mayor = 0;
    for (let k = 1; k < tops.length; k++) mayor = Math.max(mayor, tops[k] - tops[k - 1]);
    if (mayor >= UMBRAL_RENGLON_VACIO * paso) return { veredicto: "indicio", evidencia: "renglon-vacio" };
    return { veredicto: "limpia" };
  }

  return { juzgarPaso };
}

export const GLOSAS_DE_GEOMETRIA = {
  "tinta-de-movimiento": "entre las dos filas hay una banda que el lector NO capturó y que trae lo que sólo trae un movimiento (la fecha al frente, o un importe en una columna de dinero)",
  "renglon-vacio": "entre las dos filas hay un hueco vertical del tamaño de un renglón: el lugar de un movimiento del que el OCR no devolvió ni una palabra",
  "extremo-del-bloque": "la fila es la primera del detalle: no hay fila de arriba contra la cual medir el hueco",
  "salto-de-pagina": "las dos filas están en páginas distintas: no hay un paso típico que cruce el salto",
  "sin-paso-tipico": "el documento no tiene suficientes filas seguidas para estimar cuánto mide un renglón",
  "sin-columnas": "el perfil no da columnas de dinero con las que distinguir un importe de movimiento de uno de la descripción",
  "fila-sin-banda": "la fila no trae su banda vertical: no se puede ubicar en la página",
  "sin-geometria": "el llamador no pasó la geometría del documento",
};

export function glosaDeGeometria(clave) {
  return GLOSAS_DE_GEOMETRIA[clave] || null;
}
