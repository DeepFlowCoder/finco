// tercer-lector — la CADENA DE SALDO CORRIDO deja de ser sólo un acusador y pasa a PROPONER.
//
// ─── EL HUECO QUE CIERRA, Y POR QUÉ NO LO CERRABA LA DOBLE LECTURA ───────────────────────────
// El lector 1 y el lector 2 de `doble-lectura.mjs` son dos configuraciones de segmentación de
// tesseract sobre EL MISMO RÁSTER. Está medido que discrepan (recibos 0119/0120) y eso es lo que
// las vuelve útiles. Pero comparten el insumo: donde la imagen está mala en un punto, los dos
// leen igual de mal y COINCIDEN. Ahí no hay dos opiniones, hay un espejo — y un acuerdo entre
// espejos se lee como confirmación, que es el peor final posible para ese mecanismo.
//
// MEDIDO el 2026-09-08 sobre tres meses reales: en uno de los tres los dos lectores coinciden y
// los dos están mal. El carril entero se quedaba sin nada que ofrecer y el mes caía al capitán.
//
// El documento, sin embargo, trae un TERCER TESTIGO que no depende de leer bien ese renglón: su
// propia COLUMNA DE SALDO CORRIDO. `saldo[i] − saldo[i−1]` es el monto de la fila `i`, dicho por
// otra columna de píxeles y por la aritmética del banco. El repo YA lo calcula —es con lo que
// `acusarPorCadena` acusa la fila— y hasta hoy lo TIRABA en vez de ofrecerlo como lectura.
//
// Esto no construye un detector: conecta uno que ya funciona.
//
// ─── LO QUE ESTE TERCER LECTOR **NO** CUBRE (y hay que decirlo, no descubrirlo) ──────────────
// La cadena es independiente del OCR de la FILA. NO es independiente del DOCUMENTO. Si la propia
// columna de saldo se leyó mal, propone basura con cara de autoridad. Por eso sólo habla cuando
// los dos saldos que forman el paso roto están CORROBORADOS —cada uno por otro paso que sí
// cierra— y aun así quedan afuera, declarados:
//
//   1. PRODUCTOS SIN SALDO CORRIDO. Ninguna tarjeta de crédito de este repo lo imprime por
//      renglón (medido en amex, bbva y santander-crédito): para `deuda` no hay cadena, y por lo
//      tanto no hay tercer lector. Se dice por su nombre, no se rodea.
//   2. FILAS MUDAS. Donde la celda de saldo no se leyó, la cadena se CORTA: los renglones de
//      alrededor no forman paso y nunca reciben propuesta. Un tramo mudo es invisible para esto.
//   3. UN SALDO MAL LEÍDO (`saldo-sospechoso`). Los dos pasos que tocan la fila están rotos y lo
//      dudoso es el nodo. El importe que implicaría saldría de la cifra bajo sospecha.
//   4. DOS SALDOS CONSECUTIVOS MAL LEÍDOS POR LA MISMA CANTIDAD. El paso entre ellos cierra y la
//      cadena NO VE NADA. Es el punto ciego estructural de este testigo, y no lo cubre ningún
//      guard de acá: lo caza el CUADRE contra el bloque, porque esas sumas no cierran.
//   5. LOS EXTREMOS ABIERTOS. Sin `saldo_inicial`/`saldo_final` en el bloque, la primera y la
//      última fila quedan con un solo apoyo y no se propone sobre ellas.
//   6. UNA FILA PERDIDA ENTERA. Un paso roto que abarca una fila que el extractor descartó ya
//      viaja como `hueco` y nunca produce acusación, así que tampoco propuesta. Fuera de alcance,
//      igual que en `correccion-fila.mjs`.
//      ⚠ Y LA QUE SE PIERDE SIN RASTRO —ni en `omitidas` ni en `perdidas`— NO viaja como hueco:
//      la cadena acusa al VECINO y su salto es `leído + ausente`. Con el ausente en la MISMA
//      columna esa propuesta cuadraba EXACTO por los dos lados y fundía dos movimientos en una
//      fila (recibo 0216). Hoy la decide la PÁGINA antes de que llegue acá (`renglon-ausente.mjs`):
//      con un renglón de lugar entre las dos filas la implicación sale `posible-renglon-ausente`, y
//      con la página ciega no se implica un importe MAYOR que el leído. Las dos llegan como
//      `sinFundamento` y no hay propuesta.
//   7. EL BLOQUE MAL LEÍDO. Cuando el paso roto es un extremo, el saldo de la izquierda es el
//      `saldo_inicial` que el bloque imprime. Si ESE número se leyó mal, la corroboración es
//      falsa. Lo que queda de red es que el árbitro cuadra contra `cargos`/`pagos` del mismo
//      bloque y esa suma no cerraría — red, no garantía. Se declara.
//   8. LA COLUMNA. Si el salto del saldo va en el sentido contrario al de la fila, lo que la
//      cadena estaría proponiendo es "esta fila está en la otra columna", no "este importe se
//      leyó mal". Es otra afirmación con otra evidencia (la posición del importe) y este carril
//      no la mira: se aparta con motivo. Misma frontera que el rechazo `importe-con-signo`.
//
// ─── NINGUNA PROPUESTA SUYA ENTRA POR UNA PUERTA PROPIA ─────────────────────────────────────
// Lo que este módulo produce son PROPUESTAS, exactamente de la misma forma y con el mismo peso
// que las del segundo lector y las del capitán, y pasan por el MISMO `arbitrarPorElCuadre`:
// tolerancia CERO, TODO O NADA, y —desde el recibo 0126— con los DOS LADOS de la composición
// cerrando, no sólo el neto. Una propuesta de la cadena que cuadre el neto y deje la composición
// coja se rechaza igual que cualquier otra. Que el proponente sea aritmética del documento no le
// compra ni un centavo de tolerancia.
//
// ─── DONDE OTRO YA PROPUSO, LA CADENA NO DESEMPATA: LO DICE Y SE APARTA ─────────────────────
// Si el segundo lector o el capitán ya propusieron sobre esa fila, hay dos lecturas del renglón
// enfrentadas y ése es el conflicto que el CUADRE ya juzga. Meter un tercer valor ahí sería
// elegir en silencio cuál de los tres gana — justo lo que `arbitrarPorElCuadre` rechaza como
// `propuesta-en-conflicto`. Lo que la cadena hace es informar si RESPALDA o NO la propuesta
// ajena, que es evidencia sin ser un voto. Consecuencia deliberada: este carril NO puede empeorar
// ningún caso que hoy se resuelve.
//
// PURO: sin disco, sin PDF, sin base, sin binarios. LEAK-SAFE hacia afuera: las líneas llevan
// referencias de fila, motivos y conteos. El importe implicado viaja en la estructura que va al
// árbitro —igual que los de `compararLecturas`— y no aparece en ninguna línea que esto emita.

import { glosaDeAcusacion } from "./filas-sospechosas.mjs";

/**
 * Con qué firma una fila corregida por la cadena. Es parte del vocabulario de `por` que comparten
 * el árbitro y la huella append-only: quién decidió ese número.
 */
export const PROPONENTE = "cadena-de-saldo";

/**
 * Traduce lo que la cadena IMPLICA en propuestas para el árbitro.
 *
 * @param {object} acusacion  lo que devolvió `acusarPorCadena`
 * @param {object} opts
 * @param {Array<{ref:string, centavos:number, por:string}>} [opts.yaPropuestas]
 *        lo que el segundo lector y/o el capitán ya propusieron. Sobre esas filas la cadena no
 *        propone: informa si las respalda.
 * @returns {{puede:boolean, motivo?:string,
 *           propuestas:Array<{ref,centavos,por}>,
 *           cedidas:Array<{ref:string, por:string, respalda:boolean}>,
 *           sinFundamento:Array<{ref:string, fundamento:string}>}}
 */
export function propuestasDeLaCadena(acusacion, { yaPropuestas = [] } = {}) {
  const vacio = { propuestas: [], cedidas: [], sinFundamento: [] };
  if (!acusacion) return { puede: false, motivo: "sin-acusacion", ...vacio };
  if (acusacion.puede !== true) return { puede: false, motivo: acusacion.motivo || "sin-acusacion", ...vacio };
  const otras = new Map((yaPropuestas || []).map((p) => [p.ref, p]));
  const propuestas = [], cedidas = [], sinFundamento = [];
  for (const im of acusacion.implicaciones || []) {
    if (im.fundamento !== "corroborado") { sinFundamento.push({ ref: im.ref, fundamento: im.fundamento }); continue; }
    const otra = otras.get(im.ref);
    if (otra) { cedidas.push({ ref: im.ref, por: otra.por, respalda: otra.centavos === im.centavos }); continue; }
    propuestas.push({ ref: im.ref, centavos: im.centavos, por: PROPONENTE });
  }
  return { puede: true, propuestas, cedidas, sinFundamento };
}

export const GLOSAS_DE_TERCER_LECTOR = {
  "sin-acusacion": "no hay acusación de la cadena sobre la que apoyarse",
};

export function glosaDeTercerLector(motivo) {
  return GLOSAS_DE_TERCER_LECTOR[motivo] || glosaDeAcusacion(motivo) || null;
}

/**
 * El reporte del tercer lector, en texto. PURA y LEAK-SAFE: referencias, motivos y conteos.
 *
 * Lo que se imprime NO es el importe que la cadena implica: es ESTA FILA · LA CADENA PUEDE O NO
 * HABLAR DE ELLA · POR QUÉ. La fila queda nombrada al renglón, que es lo que hace falta para ir a
 * mirarla, y el número sigue siendo del capitán y del ledger.
 */
export function lineasDeTercerLector(r) {
  const cabeza = "  tercer lector — la CADENA DE SALDO CORRIDO del propio documento (independiente del OCR de la fila)";
  if (!r || r.puede !== true) {
    const g = glosaDeTercerLector(r?.motivo);
    return [`${cabeza}: NO PUEDE OPINAR [${r?.motivo || "?"}]${g ? ` — ${g}` : ""}`];
  }
  const out = [cabeza];
  for (const p of r.propuestas) out.push(`    ${p.ref}  PROPONE      — el salto del saldo corrido implica OTRO importe para esta fila, y los dos saldos que lo forman están corroborados`);
  for (const c of r.cedidas) {
    out.push(c.respalda
      ? `    ${c.ref}  RESPALDA     la propuesta de '${c.por}': la cadena implica LO MISMO. No se duplica la propuesta.`
      : `    ${c.ref}  NO RESPALDA  la propuesta de '${c.por}': la cadena implica otra cosa. NO desempata —eso lo juzga el CUADRE—, sólo lo dice.`);
  }
  for (const s of r.sinFundamento) out.push(`    ${s.ref}  SE APARTA    [${s.fundamento}] — ${glosaDeAcusacion(s.fundamento) || "sin fundamento para implicar un importe"}`);
  out.push(`    total: ${r.propuestas.length} propuesta(s) · ${r.cedidas.length} cedida(s) · ${r.sinFundamento.length} sin fundamento`);
  if (!r.propuestas.length && !r.cedidas.length) {
    out.push("    la cadena NO propone nada: un tercer lector que siempre opina es otro espejo, no un árbitro.");
  }
  return out;
}
