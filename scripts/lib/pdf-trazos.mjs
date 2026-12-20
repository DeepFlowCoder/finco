// pdf-trazos — quitarle a un PDF su CAPA DE TRAZOS antes de rasterizarlo (SPEC-F2§H1).
//
// QUÉ PROBLEMA CIERRA, y por qué no es otra vuelta de OCR. Los recibos 0129 y 0132 midieron
// todas las palancas del MOTOR —dpi (300/450/600), `psm`, `-gray`, `-mono`, `--oem`, lista negra
// de caracteres, y después un segundo motor entero (Vision)— y concluyeron bien: ninguna mueve
// la aguja de HSBC. Lo que ninguna de esas mediciones podía ver es que **el filete pegado al
// importe NO ES TINTA DEL ESCANEO**: los PDF de HSBC son TRES CAPAS —un fondo JPEG, el texto
// como stencils bilevel de 300 dpi, y las rayas de la tabla como TRAZOS VECTORIALES (`m→l→S`)—
// y el rasterizador pinta la tercera ENCIMA de la segunda. El texto estaba limpio en su propia
// capa todo este tiempo.
//
// Esto NO toca el motor, no toca el dpi, no toca la segmentación y no toca ningún juez. Cambia
// **qué bytes se le dan de comer al rasterizador**, quitándoles una capa que el propio documento
// declara como objetos aparte y que no es texto. Tiene nombre en la literatura: *form dropout*.
//
// LO QUE ESTO NO AUTORIZA. Un documento des-lineado sigue siendo una LECTURA del estado, no el
// estado: su saldo confirma bajo las condiciones de siempre. Y el juez de si entra
// sigue siendo el CUADRE contra los totales que el propio documento imprime, con la tolerancia
// donde estaba. Quitar una capa no le compra a nadie ni un centavo de tolerancia.
//
// ── LAS TRES DECISIONES QUE SOSTIENEN EL MÓDULO ────────────────────────────────────────────
//
// 1. NO SE PARCHA UN STREAM A CIEGAS: se parchan los que el DOCUMENTO declara como CONTENIDO
//    de una página (`/Type /Page` → `/Contents`). El prototipo que midió esta vía inflaba todo
//    stream que se dejara inflar y lo acotaba con un umbral de tamaño escrito a mano — y ese
//    umbral fue justamente la trampa que le dio un primer "no funciona" falso (400 000 bytes;
//    con 200 000 dos páginas de HSBC quedaban sin parchar). Un umbral de tamaño es una medición
//    de hoy disfrazada de regla; la lista de contenidos la declara el archivo en cada corrida.
//    Y de paso cierra el riesgo grande: inflar y reescribir un programa de fuente, una imagen o
//    un xref stream por que contenga un byte ` S ` corrompe el PDF en silencio.
//
// 2. LOS OPERADORES SE ENCUENTRAN TOKENIZANDO, JAMÁS CON UN `replace` SOBRE EL TEXTO. Un
//    content stream puede llevar cadenas `(…)` y `<…>` (ahí vive el texto de la página) y datos
//    binarios de imagen inline entre `ID` y `EI`. Una `S` adentro de una cadena es una letra, y
//    cambiarla por una `n` reescribe lo que dice el documento. HSBC no tiene capa de texto
//    (`BT` = 0 en los 8 medidos), así que hoy no habría diferencia — y ése es exactamente el
//    tipo de suerte que deja de valer con el próximo emisor.
//
// 3. EL PARCHE CONSERVA EL LARGO. `S`→`n` y `s`→`n` son un byte por un byte en el stream
//    INFLADO; el re-deflado se empalma en el MISMO hueco y lo que sobra se rellena con saltos
//    de línea (el consumidor flate para en el fin del deflate y los ignora). Así el `/Length`
//    del diccionario sigue diciendo la verdad y **el xref no se toca**: ni un offset se mueve.
//    Un stream cuyo re-deflado NO entre en su hueco se SALTA y se CUENTA — se informa que la
//    capa se quitó a medias, nunca se reescribe el archivo entero.
//
// FAIL-CLOSED: cero páginas con contenido ⇒ se NIEGA (`sin-trazos-sin-contenido`). Un
// des-lineado que no encuentra nada que des-linear devolvería el documento IDÉNTICO y la
// corrida saldría anunciando una lectura que no ocurrió — el instrumento mintiendo en la
// dirección que tranquiliza.

import { deflateSync } from "node:zlib";
import { inflarAcotado, MOTIVOS_DE_INFLADO } from "./pdf-inflado.mjs";
import { tokensDeContenido, objetosIndirectos, diccionarioEn } from "./pdf-contenido.mjs";

function err(codigo, mensaje) {
  const e = new Error(mensaje);
  e.codigo = codigo;
  return e;
}

/**
 * Los operadores que SÓLO trazan. Se anulan con `n` (descartar el trazo sin pintar nada), que
 * mide un byte igual que ellos.
 */
export const OPERADORES_DE_TRAZO = new Map([["S", "n"], ["s", "n"]]);

/**
 * Los operadores que PINTAN **y** trazan (`B B* b b*`). NO se tocan, y es una decisión medida:
 * los 8 estados de HSBC no usan ni uno (`m→l→S`, cero `re`, cero curvas), así que convertirlos
 * sería el arreglo especulativo que después nadie puede falsar. Lo que sí se hace es CONTARLOS
 * y devolverlos: un documento que los use queda des-lineado A MEDIAS, y eso tiene que poder
 * decirse en voz alta en vez de descubrirse como un descuadre.
 *
 * NO se rechaza por ellos: un trazo que sobra sólo puede ensuciar la lectura, jamás inventar un
 * importe, y el juez de si el documento entra sigue siendo el CUADRE.
 */
export const OPERADORES_CON_TRAZO = new Set(["B", "B*", "b", "b*"]);

/**
 * Los OPERADORES de un content stream, con su posición.
 *
 * EL RECORRIDO YA NO VIVE ACÁ: bajó a `pdf-contenido.mjs` cuando §B11-GEO estrenó la segunda
 * pregunta sobre los mismos bytes (*¿qué geometría dibuja este programa?*, que necesita los
 * OPERANDOS). Dos recorridos se habrían separado, y el que se quedara atrás es el que un día no
 * reconoce una cadena `(…)` y reescribe el texto de la página creyendo que es sintaxis. Esta
 * función conserva su firma exacta y es hoy un FILTRO sobre aquél.
 *
 * Nunca se devuelve el contenido de una cadena: el escáner de abajo emite las cadenas SIN su
 * texto. Es la misma frontera que el canal leak-safe del repo — ahí adentro vive la página.
 *
 * @param {Buffer} buf  un content stream YA inflado
 * @returns {Array<{op:string, inicio:number}>}
 */
export function operadoresDeContenido(buf) {
  return tokensDeContenido(buf)
    .filter((t) => t.t === "op")
    .map((t) => ({ op: t.v, inicio: t.i }));
}

/**
 * Anula los operadores de TRAZO de un content stream ya inflado. Devuelve un buffer NUEVO del
 * MISMO largo (la sustitución es byte por byte) — el llamador cuenta con eso para el empalme.
 *
 * @param {Buffer} buf
 * @returns {{buf:Buffer, anulados:number, conTrazo:number}}
 *   `conTrazo` = operadores que pintan Y trazan y quedaron intactos (ver OPERADORES_CON_TRAZO).
 */
export function anularTrazos(buf) {
  const out = Buffer.from(buf);
  let anulados = 0, conTrazo = 0;
  for (const { op, inicio } of operadoresDeContenido(buf)) {
    const reemplazo = OPERADORES_DE_TRAZO.get(op);
    if (reemplazo) { out.write(reemplazo, inicio, "latin1"); anulados++; continue; }
    if (OPERADORES_CON_TRAZO.has(op)) conTrazo++;
  }
  return { buf: out, anulados, conTrazo };
}

/**
 * Los objetos que el documento declara como CONTENIDO de alguna página.
 *
 * Se recorren los objetos indirectos buscando `/Type /Page` y se lee su `/Contents`, que puede
 * ser una referencia (`12 0 R`) o un ARREGLO de referencias (una página puede tener su contenido
 * partido en varios streams, y entonces son todos).
 *
 * Lo que NO hace, declarado: no abre `/Type /ObjStm`. Un PDF que guarde sus páginas dentro de un
 * object stream devolvería un conjunto VACÍO — y ahí el llamador NIEGA en vez de devolver el
 * documento sin tocar (ver `quitarTrazos`). Ciego no es verde.
 *
 * @returns {Set<number>}
 */
export function contenidosDePaginas(buf) {
  const s = buf.toString("latin1");
  const out = new Set();
  for (const [, off] of objetosIndirectos(buf)) {
    const dic = diccionarioEn(s, off);
    if (!dic || !/\/Type\s*\/Page\b/.test(dic)) continue;
    const m = /\/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/.exec(dic);
    if (!m) continue;
    const refs = m[1].matchAll(/(\d+)\s+\d+\s+R/g);
    for (const r of refs) out.add(Number(r[1]));
  }
  return out;
}

/**
 * Una COPIA del PDF con su capa de trazos anulada.
 *
 * @param {Buffer} pdf  los bytes del archivo
 * @returns {{pdf:Buffer, paginas:number, parchados:number, saltados:number,
 *            anulados:number, conTrazo:number, noInflables:number, excedenTope:number}}
 *   `paginas`     objetos de contenido que el documento declara.
 *   `parchados`   streams reescritos · `saltados` los que no entraron en su hueco.
 *   `anulados`    operadores de trazo neutralizados (0 = el documento no dibujaba rayas ahí).
 *   `conTrazo`    operadores que pintan Y trazan que quedaron enteros (des-lineado a medias).
 *   `noInflables` streams de contenido que no se dejaron inflar (¿otro filtro?).
 *   `excedenTope` streams that would INFLATE past `TOPE_INFLADO_BYTES`: they are refused and keep their strokes.
 * @throws {Error} `.codigo` = `sin-trazos-sin-contenido` · `sin-trazos-sin-streams`
 */
export function quitarTrazos(pdf) {
  const buf = Buffer.isBuffer(pdf) ? pdf : Buffer.from(pdf);
  const contenidos = contenidosDePaginas(buf);
  if (contenidos.size === 0) {
    throw err("sin-trazos-sin-contenido",
      "el PDF no declara páginas con contenido alcanzable: no hay capa de trazos que quitar");
  }
  const objetos = objetosIndirectos(buf);
  const s = buf.toString("latin1");
  const out = Buffer.from(buf);
  let parchados = 0, saltados = 0, anulados = 0, conTrazo = 0, noInflables = 0, excedenTope = 0, vistos = 0;

  for (const num of contenidos) {
    const off = objetos.get(num);
    if (off === undefined) continue;
    const a = s.indexOf("stream", off);
    if (a < 0) continue;
    let d0 = a + 6;
    if (s[d0] === "\r") d0++;
    if (s[d0] === "\n") d0++;
    const b = s.indexOf("endstream", d0);
    if (b < 0) continue;
    vistos++;
    const inflado = inflarAcotado(buf.subarray(d0, b));
    if (!inflado.datos) {
      // Left untouched (strokes stay), and counted apart so the caller can say «too big», not «odd filter».
      if (inflado.motivo === MOTIVOS_DE_INFLADO.EXCEDE_TOPE) excedenTope++; else noInflables++;
      continue;
    }
    const dec = inflado.datos;
    const r = anularTrazos(dec);
    conTrazo += r.conTrazo;
    if (r.anulados === 0) continue; // nada que reescribir: este stream no dibujaba rayas
    const z = deflateSync(r.buf, { level: 9 });
    const hueco = b - d0;
    // NO ENTRA ⇒ NO SE TOCA. Reescribir el archivo para agrandarle el hueco movería todos los
    // offsets del xref, y un xref corrido es un PDF que ningún lector abre.
    if (z.length > hueco) { saltados++; continue; }
    z.copy(out, d0);
    out.fill(0x0a, d0 + z.length, d0 + hueco);
    parchados++;
    anulados += r.anulados;
  }

  if (vistos === 0) {
    throw err("sin-trazos-sin-streams",
      "las páginas declaran contenido pero ninguno de sus streams se pudo localizar");
  }
  return { pdf: out, paginas: contenidos.size, parchados, saltados, anulados, conTrazo, noInflables, excedenTope };
}
