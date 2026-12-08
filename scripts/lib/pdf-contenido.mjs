// pdf-contenido — CÓMO SE LEEN LOS BYTES DE UN PDF. Una sola definición, dos preguntas. PURO.
//
// POR QUÉ EXISTE. Este repo ya recorría content streams en `pdf-trazos.mjs` (§H1), y ahí el
// recorrido estaba escrito para UNA pregunta: *¿dónde están los operadores?*, porque lo que hace
// ese módulo es cirugía de bytes que conserva el largo. Desde §B11-GEO hay una SEGUNDA pregunta
// —*¿qué geometría dibuja este programa?*— que necesita los OPERANDOS, no sólo los operadores.
//
// Escribir un segundo recorrido habría sido el defecto de siempre: dos definiciones del mismo
// hecho que se separan, y la que se queda atrás es la que un día no reconoce una cadena `(…)` y
// reescribe —o lee— el texto de la página como si fuera sintaxis. Así que el recorrido baja acá y
// los dos módulos lo IMPORTAN. `operadoresDeContenido` sigue existiendo con su firma exacta, ahora
// como un filtro sobre esto.
//
// ── LEAK-SAFE POR CONSTRUCCIÓN ──────────────────────────────────────────────────────────────
// EL CONTENIDO DE UNA CADENA NO SALE DE ACÁ, y no por disciplina: las cadenas `(…)` y `<…>` se
// SALTAN y se emiten como un token `str` SIN su valor. Ahí adentro vive el texto de la página —
// los importes, las descripciones, el nombre del titular— y este módulo no tiene dónde ponerlo.
// Lo que sí sale son NÚMEROS (coordenadas, geometría del papel) y NOMBRES DE OPERADOR, que son
// sintaxis. Es la misma frontera que el canal leak-safe del resto del repo.
//
// Lo que este módulo NO hace, declarado: no desencripta. Un PDF cifrado entrega streams que no
// inflan, y eso se CUENTA con su motivo en vez de devolver basura con forma de geometría.

import { inflateSync } from "node:zlib";

/** ¿Es un byte de espacio de PDF? (los seis que la especificación llama white-space) */
export const esBlanco = (c) => c === 0x00 || c === 0x09 || c === 0x0a || c === 0x0c || c === 0x0d || c === 0x20;

/** ¿Es un delimitador? `( ) < > [ ] { } / %` — lo que corta un token sin ser espacio. */
export const esDelim = (c) => c === 0x28 || c === 0x29 || c === 0x3c || c === 0x3e || c === 0x5b
  || c === 0x5d || c === 0x7b || c === 0x7d || c === 0x2f || c === 0x25;

/** La forma de un NÚMERO de PDF. `4.` y `.5` son legales; `4.5.6` no. */
const RE_NUMERO = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

/** La forma de un OPERADOR de PDF: alfabético, más `*`, `'` y `"`. */
const RE_OPERADOR = /^[A-Za-z][A-Za-z0-9*'"]*$/;

/**
 * LOS TOKENS de un content stream ya inflado, en orden.
 *
 * Cada token es `{t, …}` con `t` ∈:
 *   · `"num"`    — `{t:"num", v:number}`            un operando numérico
 *   · `"op"`     — `{t:"op", v:string, i:number}`   un operador, con su offset en el buffer
 *   · `"nombre"` — `{t:"nombre", i, fin}`           un `/Nombre`. Se emite SIN su texto, con el
 *       TRAMO DE BYTES que ocupa: un nombre puede ser un identificador del documento, así que lo
 *       que viaja es una POSICIÓN y quien la necesita la resuelve contra su propio buffer. Lo
 *       necesita `Do`, cuyo operando es el nombre con el que el XObject está declarado en
 *       `/Resources`: sin él no hay forma de saber QUÉ objeto dibuja, y el programa que lleva
 *       adentro queda sin abrir. `i` apunta al primer byte DESPUÉS de la `/`.
 *   · `"str"`    — `{t:"str"}`                      una cadena. SIN su contenido, a propósito.
 *   · `"otro"`   — `{t:"otro"}`                     `[`, `]`, `<<`, `>>`, `true`, `null`…
 *
 * EL RECORRIDO SALTA TODO LO QUE NO ES SINTAXIS EJECUTABLE, y cada salto cierra un defecto real:
 *   · `(…)` cadenas literales, con sus `\` de escape y sus paréntesis anidados — una `S` adentro
 *     de una cadena es una LETRA de la página, no un operador de trazo;
 *   · `<…>` cadenas hex (y `<<`/`>>`, que son diccionarios y pasan como delimitadores);
 *   · `%…` comentarios hasta el fin de línea;
 *   · `/Nombre` — **`/S` es un NOMBRE** (`/S /Transparency`), y tratarlo como operador hacía que
 *     `pdf-trazos` reescribiera el diccionario gráfico. Ese defecto lo cazó un test, no la
 *     revisión, y por eso el salto vive acá abajo donde no se puede olvidar;
 *   · los datos BINARIOS de una imagen inline, entre `ID` y `EI`, donde puede haber cualquier cosa.
 *
 * @param {Buffer} buf  un content stream YA inflado
 * @returns {Array<object>}
 */
export function tokensDeContenido(buf) {
  const out = [];
  let i = 0;
  const n = buf.length;
  while (i < n) {
    const c = buf[i];
    if (esBlanco(c)) { i++; continue; }
    if (c === 0x25) { // comentario
      while (i < n && buf[i] !== 0x0a && buf[i] !== 0x0d) i++;
      continue;
    }
    if (c === 0x28) { // cadena literal ( … )
      let prof = 1;
      i++;
      while (i < n && prof > 0) {
        if (buf[i] === 0x5c) { i += 2; continue; } // \escape
        if (buf[i] === 0x28) prof++;
        else if (buf[i] === 0x29) prof--;
        i++;
      }
      out.push({ t: "str" });
      continue;
    }
    if (c === 0x3c && buf[i + 1] !== 0x3c) { // cadena hex < … >  (pero no `<<`)
      i++;
      while (i < n && buf[i] !== 0x3e) i++;
      i++;
      out.push({ t: "str" });
      continue;
    }
    if (c === 0x2f) { // un NOMBRE (`/S`, `/Transparency`, `/W`): NO es un operador.
      i++;
      const desde = i;
      while (i < n && !esBlanco(buf[i]) && !esDelim(buf[i])) i++;
      out.push({ t: "nombre", i: desde, fin: i });
      continue;
    }
    if (esDelim(c)) { i++; out.push({ t: "otro" }); continue; }
    // un token regular
    const inicio = i;
    while (i < n && !esBlanco(buf[i]) && !esDelim(buf[i])) i++;
    const tok = buf.toString("latin1", inicio, i);
    if (RE_NUMERO.test(tok)) { out.push({ t: "num", v: Number(tok) }); continue; }
    if (RE_OPERADOR.test(tok)) {
      out.push({ t: "op", v: tok, i: inicio });
      // LA IMAGEN INLINE: después de `ID` viene UN byte de separación y después datos binarios
      // crudos hasta `EI`. Ahí adentro puede haber cualquier cosa, incluida una `S` suelta.
      if (tok === "ID") {
        let j = i + 1;
        while (j < n - 1) {
          if (buf[j] === 0x45 && buf[j + 1] === 0x49 && (j + 2 >= n || esBlanco(buf[j + 2])) && esBlanco(buf[j - 1])) break;
          j++;
        }
        i = j;
      }
      continue;
    }
    out.push({ t: "otro" });
  }
  return out;
}

/**
 * Los objetos indirectos del archivo: número → offset del `N G obj`.
 *
 * LA ÚLTIMA DEFINICIÓN GANA: un PDF con actualizaciones incrementales redefine objetos al final
 * del archivo, y el que vale es el último. Quedarse con el primero devolvería el contenido viejo
 * de una página que el documento ya reemplazó.
 */
export function objetosIndirectos(buf) {
  const s = buf.toString("latin1");
  const mapa = new Map();
  const re = /(?:^|[\s>])(\d+)\s+(\d+)\s+obj\b/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    mapa.set(Number(m[1]), m.index + m[0].indexOf(m[1]));
  }
  return mapa;
}

/** El diccionario `<< … >>` que abre en `desde`, como texto crudo. null si no hay. */
export function diccionarioEn(s, desde) {
  const a = s.indexOf("<<", desde);
  if (a < 0) return null;
  let prof = 0, i = a;
  while (i < s.length) {
    if (s.startsWith("<<", i)) { prof++; i += 2; continue; }
    if (s.startsWith(">>", i)) { prof--; i += 2; if (prof === 0) return s.slice(a, i); continue; }
    i++;
  }
  return null;
}

/**
 * El diccionario de un objeto indirecto, acotado a SU cuerpo (hasta `endobj` o `stream`).
 *
 * POR QUÉ SE ACOTA, y no es celo: `diccionarioEn` busca el primer `<<` A PARTIR de un offset, y si
 * el objeto no trae diccionario (un número suelto, un arreglo) se lleva el del objeto SIGUIENTE —
 * y entonces una página hereda el `/MediaBox` de otra cosa. Se devuelve `null`, que es la
 * respuesta honesta.
 */
export function diccionarioDeObjeto(s, off) {
  const fin = Math.min(
    ...[s.indexOf("endobj", off), s.indexOf("stream", off)].filter((k) => k >= 0).concat([s.length]),
  );
  const dic = diccionarioEn(s, off);
  if (!dic) return null;
  return s.indexOf(dic, off) < fin ? dic : null;
}

/**
 * Los bytes CRUDOS del stream de un objeto (sin desfiltrar), o null si no tiene.
 *
 * EL LARGO LO MANDA `/Length` CUANDO ES UN ENTERO DIRECTO, y sólo si no lo es se corta en
 * `endstream`. La diferencia se ve en un stream SIN filtro: el salto de línea que separa los
 * datos de la palabra `endstream` es parte del DELIMITADOR, no del contenido, y quedárselo le
 * agrega un byte a cada stream crudo. Con `/FlateDecode` no se nota (el inflador para en el fin
 * del deflate), o sea que es de los defectos que sólo aparecen con el material de prueba — que es
 * justo el que se genera sin comprimir.
 */
export function bytesDeStream(buf, s, off) {
  const a = s.indexOf("stream", off);
  if (a < 0) return null;
  const finDic = s.indexOf("endobj", off) >= 0 ? s.indexOf("endobj", off) : s.length;
  if (a > finDic) return null;
  let d0 = a + 6;
  if (s[d0] === "\r") d0++;
  if (s[d0] === "\n") d0++;
  const b = s.indexOf("endstream", d0);
  if (b < 0) return null;
  const dic = diccionarioEn(s, off) || "";
  const m = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dic);
  const largo = m ? Number(m[1]) : null;
  if (largo != null && d0 + largo <= b) return buf.subarray(d0, d0 + largo);
  // Sin `/Length` utilizable se corta en `endstream` y se descarta UN fin de línea, que es el
  // delimitador. Dos serían contenido.
  let fin = b;
  if (s[fin - 1] === "\n") fin--;
  if (s[fin - 1] === "\r") fin--;
  return buf.subarray(d0, fin);
}

/**
 * El stream de un objeto, DESFILTRADO cuando se puede.
 *
 * Hoy se entienden dos casos: sin filtro y `/FlateDecode`. Cualquier otro (`/DCTDecode` de un
 * JPEG, `/CCITTFaxDecode` de un escaneo, un PDF cifrado) devuelve `null` con su motivo — nunca
 * bytes a medio decodificar, que río abajo se leerían como geometría inventada.
 *
 * @returns {{datos:Buffer}|{motivo:string}}
 */
export function streamDesfiltrado(buf, s, off) {
  const dic = diccionarioEn(s, off) || "";
  const crudo = bytesDeStream(buf, s, off);
  if (!crudo) return { motivo: "sin-stream" };
  const filtros = /\/Filter\s*(\/\w+|\[[^\]]*\])/.exec(dic);
  const lista = filtros ? (filtros[1].match(/\/(\w+)/g) || []).map((f) => f.slice(1)) : [];
  if (!lista.length) return { datos: crudo };
  if (lista.length === 1 && (lista[0] === "FlateDecode" || lista[0] === "Fl")) {
    try { return { datos: inflateSync(crudo) }; } catch { return { motivo: "no-infla" }; }
  }
  return { motivo: "filtro-no-entendido" };
}

/**
 * LOS OBJETOS QUE VIVEN DENTRO DE UN OBJECT STREAM (`/Type /ObjStm`), expandidos.
 *
 * POR QUÉ HACE FALTA. Desde PDF 1.5 un documento puede guardar sus diccionarios —incluidas las
 * PÁGINAS— comprimidos dentro de otro objeto. Un escáner de `N G obj` no los ve, y un lector que
 * sólo escanee así devuelve CERO páginas sobre un archivo perfectamente normal. `pdf-trazos.mjs`
 * declara esa ceguera y falla cerrado; acá se cierra, porque este módulo es un INSTRUMENTO DE
 * MEDICIÓN y un instrumento que dice «no se pudo mirar» donde sí se podía no mide nada.
 *
 * Un ObjStm empieza con `N` pares `num offset` y después los cuerpos, desplazados por `/First`.
 *
 * @returns {Map<number, string>} número de objeto → su cuerpo como texto
 */
export function objetosEnObjStm(buf) {
  const s = buf.toString("latin1");
  const out = new Map();
  for (const [, off] of objetosIndirectos(buf)) {
    const dic = diccionarioDeObjeto(s, off);
    if (!dic || !/\/Type\s*\/ObjStm\b/.test(dic)) continue;
    const r = streamDesfiltrado(buf, s, off);
    if (!r.datos) continue;
    const n = Number(/\/N\s+(\d+)/.exec(dic)?.[1]);
    const first = Number(/\/First\s+(\d+)/.exec(dic)?.[1]);
    if (!Number.isFinite(n) || !Number.isFinite(first)) continue;
    const texto = r.datos.toString("latin1");
    const cabecera = texto.slice(0, first).trim().split(/\s+/).map(Number);
    for (let k = 0; k < n; k++) {
      const num = cabecera[2 * k];
      const rel = cabecera[2 * k + 1];
      if (!Number.isFinite(num) || !Number.isFinite(rel)) continue;
      const sigRel = k + 1 < n ? cabecera[2 * k + 3] : null;
      const desde = first + rel;
      const hasta = Number.isFinite(sigRel) && sigRel !== null ? first + sigRel : texto.length;
      out.set(num, texto.slice(desde, hasta));
    }
  }
  return out;
}

/**
 * UN DOCUMENTO ABIERTO: el índice de objetos (sueltos y dentro de object streams) y la forma de
 * pedirle a cada uno su diccionario o su stream.
 *
 * `dic(num)` prefiere el objeto SUELTO sobre el que vive en un ObjStm: una actualización
 * incremental reescribe objetos sueltos al final del archivo, y ésos son los que valen.
 */
export function abrirDocumento(pdf) {
  const buf = Buffer.isBuffer(pdf) ? pdf : Buffer.from(pdf);
  const s = buf.toString("latin1");
  const sueltos = objetosIndirectos(buf);
  const comprimidos = objetosEnObjStm(buf);
  return {
    buf,
    s,
    sueltos,
    comprimidos,
    dic(num) {
      const off = sueltos.get(num);
      if (off !== undefined) {
        const d = diccionarioDeObjeto(s, off);
        if (d) return d;
      }
      const cuerpo = comprimidos.get(num);
      return cuerpo ? diccionarioEn(cuerpo, 0) : null;
    },
    stream(num) {
      const off = sueltos.get(num);
      if (off === undefined) return { motivo: "objeto-ausente" };
      return streamDesfiltrado(buf, s, off);
    },
  };
}

/** La primera referencia indirecta (`N G R`) que aparece tras una clave del diccionario. */
export function refDe(dic, clave) {
  const m = new RegExp(`/${clave}\\s+(\\d+)\\s+\\d+\\s+R`).exec(dic || "");
  return m ? Number(m[1]) : null;
}

/** Todas las referencias de un valor que puede ser una ref suelta o un arreglo de refs. */
export function refsDe(dic, clave) {
  const m = new RegExp(`/${clave}\\s*(\\[[\\s\\S]*?\\]|\\d+\\s+\\d+\\s+R)`).exec(dic || "");
  if (!m) return [];
  return [...m[1].matchAll(/(\d+)\s+\d+\s+R/g)].map((r) => Number(r[1]));
}

/**
 * EL DICCIONARIO QUE CUELGA DE UNA CLAVE, venga como venga. `null` si no está o no se puede leer.
 *
 * En PDF el MISMO valor se escribe de DOS formas —inline (`/Resources << … >>`) o por referencia
 * indirecta (`/Resources 7 0 R`)— y el productor elige cuál sin avisar. Un lector que sólo
 * contemple una de las dos no falla ruidoso: devuelve `null` y el documento parece no declarar lo
 * que sí declara. Medido en los estados de `santander-crédito`: sus páginas usan la forma INLINE y
 * los XObjects de formulario que cuelgan de ellas usan la INDIRECTA, en el mismo archivo.
 */
export function subdiccionario(doc, dic, clave) {
  const m = new RegExp(`/${clave}\\s*(?:(\\d+)\\s+\\d+\\s+R|(<<))`).exec(dic || "");
  if (!m) return null;
  if (m[1]) return doc.dic(Number(m[1]));
  return diccionarioEn(dic, m.index);
}

/**
 * Las entradas `/Nombre N G R` de un diccionario: nombre → número de objeto.
 *
 * Es el mapa con el que un `Do` se resuelve: su operando es el NOMBRE con el que el XObject está
 * declarado en `/Resources /XObject`, y el nombre no dice nada por sí solo. Lo que NO se acepta es
 * un valor inline: un XObject es un objeto con stream, y un stream no puede vivir dentro de otro
 * diccionario — un `/Nombre << … >>` ahí no es un XObject, y no se lo trata como si lo fuera.
 */
export function entradasIndirectas(dic) {
  const out = new Map();
  for (const m of (dic || "").matchAll(/\/([^\s/<>[\]()]+)\s+(\d+)\s+\d+\s+R/g)) {
    if (!out.has(m[1])) out.set(m[1], Number(m[2]));
  }
  return out;
}

/** Un arreglo de cuatro números (`/MediaBox [0 0 612 792]`), o null. */
export function rectanguloDe(dic, clave) {
  const m = new RegExp(`/${clave}\\s*\\[([^\\]]*)\\]`).exec(dic || "");
  if (!m) return null;
  const v = m[1].trim().split(/\s+/).map(Number);
  if (v.length !== 4 || v.some((x) => !Number.isFinite(x))) return null;
  return v;
}

/** El número de objeto del catálogo (`/Type /Catalog`). */
export function catalogoDe(doc) {
  const m = /\/Root\s+(\d+)\s+\d+\s+R/.exec(doc.s);
  if (m && doc.dic(Number(m[1]))) return Number(m[1]);
  for (const num of doc.sueltos.keys()) {
    if (/\/Type\s*\/Catalog\b/.test(doc.dic(num) || "")) return num;
  }
  for (const num of doc.comprimidos.keys()) {
    if (/\/Type\s*\/Catalog\b/.test(doc.dic(num) || "")) return num;
  }
  return null;
}

/**
 * LAS PÁGINAS EN ORDEN, recorriendo el árbol `/Pages` → `/Kids`.
 *
 * EL ORDEN NO ES COSMÉTICA: el número de página es lo único que empareja esta lectura con la que
 * hace `pdftoppm` (que rasteriza en orden de árbol). Un conjunto sin orden —lo que devuelve
 * `contenidosDePaginas` de `pdf-trazos`, que no lo necesita— dejaría la geometría de la página 3
 * contra las palabras de la 5, y las dos lecturas parecerían no tener nada que ver.
 *
 * Los atributos HEREDABLES (`/MediaBox`, `/CropBox`, `/Rotate`, `/Resources`) bajan del nodo padre
 * al hijo, que es lo que la especificación manda y lo que hace que una página sin `/MediaBox`
 * propio no quede sin tamaño.
 *
 * @returns {Array<{num:number, dic:string, heredado:object}>}
 */
export function paginasOrdenadas(doc) {
  const raiz = catalogoDe(doc);
  if (raiz == null) return [];
  const pages = refDe(doc.dic(raiz), "Pages");
  if (pages == null) return [];
  const out = [];
  const visto = new Set();
  const bajar = (num, heredado) => {
    if (visto.has(num) || out.length > 5000) return; // ciclo o árbol absurdo: se corta
    visto.add(num);
    const dic = doc.dic(num);
    if (!dic) return;
    const propio = {
      mediaBox: rectanguloDe(dic, "MediaBox") ?? heredado.mediaBox,
      cropBox: rectanguloDe(dic, "CropBox") ?? heredado.cropBox,
      rotate: (() => {
        const m = /\/Rotate\s+(-?\d+)/.exec(dic);
        return m ? Number(m[1]) : heredado.rotate;
      })(),
      // `/Resources` también BAJA del padre, y este renglón faltaba mientras la cabecera de acá
      // arriba ya lo prometía. Sin él, una página que declara sus recursos en el nodo `/Pages`
      // —forma legal y común— se lee como una página SIN recursos, y todo `Do` suyo queda sin
      // resolver: el documento diría «no dibujo nada» teniendo su tabla adentro.
      recursos: subdiccionario(doc, dic, "Resources") ?? heredado.recursos,
    };
    if (/\/Type\s*\/Page\b/.test(dic) && !/\/Type\s*\/Pages\b/.test(dic)) {
      out.push({ num, dic, heredado: propio });
      return;
    }
    for (const k of refsDe(dic, "Kids")) bajar(k, propio);
  };
  bajar(pages, { mediaBox: null, cropBox: null, rotate: 0, recursos: null });
  return out;
}
