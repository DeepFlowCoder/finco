// pdf-trazos — el des-lineado, y sus SABOTAJES.
//
// El material es un PDF MÍNIMO fabricado acá mismo, byte a byte: un catálogo, una página con su
// content stream deflado, y —a propósito— un objeto que NO es página con los mismos bytes
// adentro. Nunca se abre un documento real, y no hace falta: lo que este módulo decide es
// SINTAXIS DE PDF, y la sintaxis se puede escribir.

import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync, inflateSync } from "node:zlib";
import {
  quitarTrazos, anularTrazos, operadoresDeContenido, contenidosDePaginas,
  OPERADORES_DE_TRAZO, OPERADORES_CON_TRAZO,
} from "./pdf-trazos.mjs";

/**
 * Un PDF mínimo con N objetos. `contenido` es el content stream de la página (se defla);
 * `extra` son bytes crudos que se meten como OTRO objeto indirecto — el que sirve para probar
 * que sólo se toca lo que el documento declara como contenido de una página.
 */
function pdfMinimo(contenido, { extra = null, tipoPagina = "/Page" } = {}) {
  const z = deflateSync(Buffer.from(contenido, "latin1"), { level: 9 });
  const partes = [
    Buffer.from("%PDF-1.4\n", "latin1"),
    Buffer.from("1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n", "latin1"),
    Buffer.from("2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n", "latin1"),
    Buffer.from(`3 0 obj << /Type ${tipoPagina} /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >> endobj\n`, "latin1"),
    Buffer.from(`4 0 obj << /Length ${z.length} /Filter /FlateDecode >>\nstream\n`, "latin1"),
    z,
    Buffer.from("\nendstream endobj\n", "latin1"),
  ];
  if (extra) {
    const ze = deflateSync(Buffer.from(extra, "latin1"), { level: 9 });
    partes.push(Buffer.from(`5 0 obj << /Length ${ze.length} /Filter /FlateDecode /Subtype /Type1C >>\nstream\n`, "latin1"));
    partes.push(ze);
    partes.push(Buffer.from("\nendstream endobj\n", "latin1"));
  }
  partes.push(Buffer.from("trailer << /Root 1 0 R /Size 6 >>\n%%EOF\n", "latin1"));
  return Buffer.concat(partes);
}

/** El content stream de la página `n` de un PDF ya parchado, inflado. */
function contenidoDe(buf, objeto = 4) {
  const s = buf.toString("latin1");
  const off = s.indexOf(`${objeto} 0 obj`);
  const a = s.indexOf("stream", off) + 7;
  const b = s.indexOf("endstream", a);
  return inflateSync(buf.subarray(a, b)).toString("latin1");
}

const ENREJADO = "q 1 w 10 10 m 100 10 l S 20 20 m 200 20 l S 30 30 m 300 30 l S Q\n";

// ─── el tokenizador ──────────────────────────────────────────────────────────

test("los operadores se encuentran TOKENIZANDO: una `S` dentro de una cadena es una LETRA", () => {
  // El defecto que esto impide: un `replace` sobre el texto del stream cambia la `S` de una
  // palabra de la página por una `n`, o sea REESCRIBE lo que el documento dice. HSBC no tiene
  // capa de texto y hoy no habría diferencia — ésa es justo la clase de suerte que deja de
  // valer con el próximo emisor.
  const ops = operadoresDeContenido(Buffer.from("BT (UNA S SUELTA) Tj ET 1 1 m 2 2 l S", "latin1"));
  assert.deepEqual(ops.map((o) => o.op), ["BT", "Tj", "ET", "m", "l", "S"]);
});

test("las cadenas HEX, los comentarios y los paréntesis ANIDADOS tampoco entregan operadores", () => {
  const ops = operadoresDeContenido(Buffer.from("<53 53 53> Tj % un comentario con S\n((anidado S) mas S) Tj n", "latin1"));
  assert.deepEqual(ops.map((o) => o.op), ["Tj", "Tj", "n"]);
});

test("el paréntesis ESCAPADO no cierra la cadena (y lo de adentro sigue sin ser operador)", () => {
  const ops = operadoresDeContenido(Buffer.from("(a\\) S b) Tj", "latin1"));
  assert.deepEqual(ops.map((o) => o.op), ["Tj"]);
});

test("los datos BINARIOS de una imagen inline se saltan enteros (ahí adentro hay de todo)", () => {
  const ops = operadoresDeContenido(Buffer.from("BI /W 2 /H 2 ID \x00 S \x01 l m \xff EI Q", "latin1"));
  assert.deepEqual(ops.map((o) => o.op), ["BI", "ID", "EI", "Q"]);
});

test("un NÚMERO no es un operador, y un NOMBRE (`/S`) tampoco — éste cazó un defecto real", () => {
  // `/S /Transparency` es un par nombre-valor de un diccionario gráfico. Saltarse sólo la `/`
  // deja `S` suelta como token regular y la anulación reescribiría el NOMBRE (`/n`),
  // corrompiendo el documento. El tokenizador consume el nombre entero.
  const ops = operadoresDeContenido(Buffer.from("1 0 0 1 72 720 cm /S /Transparency 5.5 w", "latin1"));
  assert.deepEqual(ops.map((o) => o.op), ["cm", "w"]);
  // y el sabotaje que lo prueba: un contenido que SÓLO trae el nombre no se parcha.
  const r = anularTrazos(Buffer.from("/S /Transparency gs", "latin1"));
  assert.equal(r.anulados, 0);
  assert.equal(r.buf.toString("latin1"), "/S /Transparency gs");
});

// ─── la anulación ────────────────────────────────────────────────────────────

test("anularTrazos cambia `S`/`s` por `n` y conserva el LARGO exacto (el empalme cuenta con eso)", () => {
  const dec = Buffer.from(ENREJADO, "latin1");
  const r = anularTrazos(dec);
  assert.equal(r.anulados, 3);
  assert.equal(r.buf.length, dec.length, "un byte por un byte: el hueco del stream no se mueve");
  assert.equal(r.buf.toString("latin1").includes(" S "), false);
  assert.equal((r.buf.toString("latin1").match(/ n /g) || []).length, 3);
});

test("los operadores que PINTAN y trazan quedan ENTEROS, y se CUENTAN (des-lineado a medias)", () => {
  // Decisión medida: los estados de HSBC no usan ni uno (`m→l→S`, cero `re`, cero curvas), así
  // que convertirlos sería el arreglo especulativo que después nadie puede falsar. Lo que NO se
  // hace es callarlo: un documento que los use queda des-lineado a medias y hay que poder
  // decirlo en voz alta en vez de descubrirlo como un descuadre.
  const r = anularTrazos(Buffer.from("1 1 m 2 2 l B 3 3 m 4 4 l b* 5 5 m 6 6 l S", "latin1"));
  assert.equal(r.anulados, 1, "sólo la `S`");
  assert.equal(r.conTrazo, 2, "la `B` y la `b*` se cuentan y no se tocan");
  assert.match(r.buf.toString("latin1"), /l B /);
  assert.match(r.buf.toString("latin1"), /l b\* /);
  // Y las dos listas son DISJUNTAS: un operador no puede estar en las dos.
  for (const k of OPERADORES_DE_TRAZO.keys()) assert.equal(OPERADORES_CON_TRAZO.has(k), false);
});

test("el reemplazo de cada operador de trazo MIDE LO MISMO que el operador (si no, el empalme miente)", () => {
  for (const [op, rep] of OPERADORES_DE_TRAZO) assert.equal(op.length, rep.length, op);
});

// ─── qué se parcha, y qué NO ─────────────────────────────────────────────────

test("sólo se parcha lo que el documento DECLARA como contenido de una página", () => {
  const pdf = pdfMinimo(ENREJADO, { extra: "un programa de fuente con S adentro y mas S" });
  assert.deepEqual([...contenidosDePaginas(pdf)], [4]);
  const r = quitarTrazos(pdf);
  assert.equal(r.paginas, 1);
  assert.equal(r.parchados, 1);
  assert.equal(r.anulados, 3);
  // EL OTRO OBJETO NO SE TOCÓ. Inflar y reescribir un programa de fuente, una imagen o un xref
  // stream porque contiene un byte ` S ` corrompe el PDF en silencio: es el riesgo que el
  // prototipo corría al acotar por TAMAÑO de stream en vez de por lo que el documento declara.
  assert.equal(contenidoDe(r.pdf, 5), "un programa de fuente con S adentro y mas S");
  assert.equal(contenidoDe(r.pdf, 4).includes(" S "), false, "el de la página sí");
});

test("el archivo parchado mide LO MISMO: el xref no se toca, ni un offset se mueve", () => {
  const pdf = pdfMinimo(ENREJADO);
  const r = quitarTrazos(pdf);
  assert.equal(r.pdf.length, pdf.length);
  // Y el diccionario del stream sigue diciendo la verdad sobre su hueco.
  assert.equal(r.pdf.toString("latin1").indexOf("4 0 obj"), pdf.toString("latin1").indexOf("4 0 obj"));
});

test("un documento SIN páginas alcanzables se NIEGA: ciego no es verde", () => {
  // Devolver el documento IDÉNTICO haría que la corrida anunciara una lectura des-lineada que
  // no ocurrió — el instrumento mintiendo en la dirección que tranquiliza. Pasa de verdad con
  // un PDF que guarde sus páginas dentro de un object stream, que este módulo no abre.
  const pdf = pdfMinimo(ENREJADO, { tipoPagina: "/OtraCosa" });
  assert.throws(() => quitarTrazos(pdf), (e) => e.codigo === "sin-trazos-sin-contenido");
});

test("un contenido SIN trazos no se reescribe, y el informe lo DICE con un cero", () => {
  const pdf = pdfMinimo("BT (hola) Tj ET\n");
  const r = quitarTrazos(pdf);
  assert.equal(r.parchados, 0);
  assert.equal(r.anulados, 0, "cero = este documento no dibujaba rayas vectoriales");
  assert.equal(r.pdf.equals(pdf), true, "y el archivo sale idéntico, byte a byte");
});

test("una página con su contenido en VARIOS streams los declara todos", () => {
  const pdf = pdfMinimo(ENREJADO).toString("latin1")
    .replace("/Contents 4 0 R", "/Contents [4 0 R 9 0 R]");
  assert.deepEqual([...contenidosDePaginas(Buffer.from(pdf, "latin1"))].sort(), [4, 9]);
});

test("SABOTAJE — que el des-lineado no haga nada NO puede pasar desapercibido", () => {
  // El control que atrapa la regresión silenciosa: si `anularTrazos` dejara de encontrar los
  // operadores (por un tokenizador roto, por una lista vacía), `anulados` cae a 0 y el llamador
  // tiene con qué avisar. Un módulo que devuelve el documento sin tocar y no lo dice es
  // exactamente el fallo que no se ve.
  const pdf = pdfMinimo(ENREJADO);
  assert.ok(quitarTrazos(pdf).anulados > 0, "el fixture SÍ trae trazos: si esto da 0, el módulo murió");
});
