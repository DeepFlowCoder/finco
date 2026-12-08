// pdf-contenido — CÓMO SE LEEN LOS BYTES DE UN PDF. Una definición, dos preguntas.
//
// Este archivo prueba el recorrido que `pdf-trazos` (que hace cirugía de bytes) y `pdf-rayas`
// (que lee geometría) COMPARTEN. Que lo compartan es el punto: dos recorridos se separan, y el
// que se queda atrás es el que un día no reconoce una cadena `(…)` y trata el texto de la página
// como si fuera sintaxis.

import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import {
  tokensDeContenido, objetosIndirectos, diccionarioEn, diccionarioDeObjeto,
  streamDesfiltrado, objetosEnObjStm, abrirDocumento, paginasOrdenadas,
  refDe, refsDe, rectanguloDe, catalogoDe,
} from "./pdf-contenido.mjs";

const B = (s) => Buffer.from(s, "latin1");
const ops = (s) => tokensDeContenido(B(s)).filter((t) => t.t === "op").map((t) => t.v);
const nums = (s) => tokensDeContenido(B(s)).filter((t) => t.t === "num").map((t) => t.v);

// ─── el escáner ──────────────────────────────────────────────────────────────

test("el CONTENIDO de una cadena NO sale de acá, y no por disciplina", () => {
  // Ahí adentro vive el texto de la página: los importes, las descripciones, el nombre del
  // titular. Se emite un token `str` SIN su valor, así que no hay dónde filtrarlo.
  const t = tokensDeContenido(B("BT (UN IMPORTE SECRETO 1,234.56) Tj ET <414243> Tj"));
  assert.deepEqual(t.filter((x) => x.t === "str").map((x) => Object.keys(x)), [["t"], ["t"]]);
  assert.equal(JSON.stringify(t).includes("SECRETO"), false);
  assert.equal(JSON.stringify(t).includes("1,234"), false);
});

test("una `S` dentro de una cadena es una LETRA, no un operador de trazo", () => {
  assert.deepEqual(ops("BT (UNA S SUELTA) Tj ET 1 1 m 2 2 l S"), ["BT", "Tj", "ET", "m", "l", "S"]);
});

test("`/S` es un NOMBRE: tratarlo como operador reescribía el diccionario gráfico", () => {
  // El defecto que un test cazó en `pdf-trazos`, y que por eso el salto vive acá abajo, donde no
  // se puede olvidar: saltarse sólo la `/` deja el nombre suelto como token regular.
  assert.deepEqual(ops("<< /S /Transparency /Type /Group >>"), []);
  assert.equal(tokensDeContenido(B("/S /Transparency")).filter((t) => t.t === "nombre").length, 2);
});

test("los datos BINARIOS de una imagen inline se SALTAN: ahí puede haber cualquier cosa", () => {
  const sucio = "BI /W 4 /H 4 ID \x00S m l S\x00 EI Q";
  assert.deepEqual(ops(sucio), ["BI", "ID", "EI", "Q"]);
});

test("un comentario `%` se salta hasta el fin de línea", () => {
  assert.deepEqual(ops("% 1 1 m 2 2 l S\n3 3 m"), ["m"]);
});

test("los NÚMEROS salen como operandos: es lo que `pdf-rayas` necesita y `pdf-trazos` no", () => {
  assert.deepEqual(nums("1 0 0 1 100.5 -50 cm"), [1, 0, 0, 1, 100.5, -50]);
  assert.deepEqual(nums(".5 w 4. 0 m"), [0.5, 4, 0]);
});

test("un token que no es número ni operador sale como `otro`, no se inventa nada", () => {
  const t = tokensDeContenido(B("[3 2] 0 d true null"));
  assert.deepEqual(ops("[3 2] 0 d true null"), ["d", "true", "null"]);
  assert.ok(t.some((x) => x.t === "otro"));
});

// ─── la estructura del archivo ───────────────────────────────────────────────

test("la ÚLTIMA definición de un objeto gana: un PDF actualizado redefine al final", () => {
  // Quedarse con la primera devolvería el contenido VIEJO de una página que el documento ya
  // reemplazó — y el lector estaría midiendo un documento que nadie ve.
  const buf = B("1 0 obj << /A 1 >> endobj\n1 0 obj << /A 2 >> endobj\n");
  const off = objetosIndirectos(buf).get(1);
  assert.match(diccionarioEn(buf.toString("latin1"), off), /\/A 2/);
});

test("un objeto SIN diccionario no se lleva el del siguiente", () => {
  // `diccionarioEn` busca el primer `<<` a partir de un offset; sin acotar al cuerpo del objeto,
  // una página sin `/MediaBox` propio heredaría el de otra cosa.
  const s = "1 0 obj 42 endobj\n2 0 obj << /Type /Page >> endobj\n";
  const buf = B(s);
  assert.equal(diccionarioDeObjeto(s, objetosIndirectos(buf).get(1)), null);
  assert.match(diccionarioDeObjeto(s, objetosIndirectos(buf).get(2)), /\/Page/);
});

test("un stream sin filtro y uno `/FlateDecode` se leen los dos", () => {
  // Las fixtures de este repo se generan sin comprimir; los documentos reales vienen deflados.
  const crudo = B("1 0 obj << /Length 5 >>\nstream\nHOLA!\nendstream endobj\n");
  assert.equal(streamDesfiltrado(crudo, crudo.toString("latin1"), 0).datos.toString("latin1"), "HOLA!");
  const z = deflateSync(B("HOLA!"), { level: 9 });
  const flate = Buffer.concat([B(`1 0 obj << /Length ${z.length} /Filter /FlateDecode >>\nstream\n`), z, B("\nendstream endobj\n")]);
  assert.equal(streamDesfiltrado(flate, flate.toString("latin1"), 0).datos.toString("latin1"), "HOLA!");
});

test("un filtro que no se entiende devuelve MOTIVO, jamás bytes a medio decodificar", () => {
  // Un JPEG (`/DCTDecode`) o un escaneo CCITT leídos crudos serían basura con forma de geometría.
  const buf = B("1 0 obj << /Length 4 /Filter /DCTDecode >>\nstream\nABCD\nendstream endobj\n");
  const r = streamDesfiltrado(buf, buf.toString("latin1"), 0);
  assert.equal(r.datos, undefined);
  assert.equal(r.motivo, "filtro-no-entendido");
});

// ─── los objetos comprimidos, que es la ceguera que se cerró ─────────────────

test("las páginas dentro de un `/Type /ObjStm` SE ENCUENTRAN: un escáner de `N 0 obj` es ciego a ellas", () => {
  // Desde PDF 1.5 un documento puede guardar sus diccionarios —incluidas las PÁGINAS—
  // comprimidos dentro de otro objeto. Sin expandirlos, un lector devuelve CERO páginas sobre un
  // archivo perfectamente normal, y ese cero se lee como «este documento no dibuja nada».
  // Los offsets se CALCULAN, no se teclean: un par mal escrito trunca el diccionario y el test
  // pasaría a medir un ObjStm roto en vez del lector.
  const partes = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 612 792] >>",
    "<< /Type /Page /Parent 2 0 R /Contents 5 0 R >>",
  ];
  let corrido = 0;
  const pares = partes.map((cuerpo, i) => { const p = `${i + 1} ${corrido}`; corrido += cuerpo.length; return p; });
  const cab = `${pares.join(" ")} `;
  const cuerpos = partes.join("");
  const z = deflateSync(B(cab + cuerpos), { level: 9 });
  const contenido = B("0.5 w 50 700 m 550 700 l S");
  const pdf = Buffer.concat([
    B("%PDF-1.5\n"),
    B(`4 0 obj << /Type /ObjStm /N 3 /First ${cab.length} /Length ${z.length} /Filter /FlateDecode >>\nstream\n`),
    z, B("\nendstream endobj\n"),
    B(`5 0 obj << /Length ${contenido.length} >>\nstream\n`), contenido, B("\nendstream endobj\n"),
    B("%%EOF\n"),
  ]);
  const comprimidos = objetosEnObjStm(pdf);
  assert.equal(comprimidos.size, 3);
  const doc = abrirDocumento(pdf);
  assert.equal(catalogoDe(doc), 1, "el catálogo se encuentra aunque viva comprimido");
  const pgs = paginasOrdenadas(doc);
  assert.equal(pgs.length, 1);
  assert.equal(refsDe(pgs[0].dic, "Contents")[0], 5);
  assert.deepEqual(pgs[0].heredado.mediaBox, [0, 0, 612, 792], "la caja se HEREDA del nodo /Pages");
});

test("el objeto SUELTO le gana al comprimido: una actualización incremental reescribe al final", () => {
  const cuerpos = "<< /Type /Catalog /Pages 2 0 R >>";
  const cab = "1 0 ";
  const z = deflateSync(B(cab + cuerpos), { level: 9 });
  const pdf = Buffer.concat([
    B("%PDF-1.5\n"),
    B(`4 0 obj << /Type /ObjStm /N 1 /First ${cab.length} /Length ${z.length} /Filter /FlateDecode >>\nstream\n`),
    z, B("\nendstream endobj\n"),
    B("1 0 obj << /Type /Catalog /Pages 9 0 R >> endobj\n"),
    B("%%EOF\n"),
  ]);
  assert.equal(refDe(abrirDocumento(pdf).dic(1), "Pages"), 9);
});

// ─── el orden y la herencia del árbol de páginas ─────────────────────────────

test("las páginas salen en orden de `/Kids`, y un árbol ANIDADO se recorre entero", () => {
  const pdf = B([
    "%PDF-1.4",
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R 6 0 R] /Count 3 /MediaBox [0 0 612 792] >> endobj",
    "3 0 obj << /Type /Pages /Parent 2 0 R /Kids [4 0 R 5 0 R] /Count 2 /Rotate 0 >> endobj",
    "4 0 obj << /Type /Page /Parent 3 0 R /Contents 10 0 R >> endobj",
    "5 0 obj << /Type /Page /Parent 3 0 R /Contents 11 0 R /CropBox [10 10 602 782] >> endobj",
    "6 0 obj << /Type /Page /Parent 2 0 R /Contents 12 0 R >> endobj",
    "trailer << /Root 1 0 R >>",
    "%%EOF",
  ].join("\n"));
  const pgs = paginasOrdenadas(abrirDocumento(pdf));
  assert.deepEqual(pgs.map((p) => p.num), [4, 5, 6]);
  assert.deepEqual(pgs[0].heredado.mediaBox, [0, 0, 612, 792], "heredada de dos niveles arriba");
  assert.deepEqual(pgs[1].heredado.cropBox, [10, 10, 602, 782], "la propia gana");
  assert.equal(pgs[2].heredado.cropBox, null, "y no se contagia a la hermana");
});

test("un ciclo en `/Kids` no cuelga el recorrido", () => {
  const pdf = B([
    "%PDF-1.4",
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [2 0 R 3 0 R] /Count 1 /MediaBox [0 0 612 792] >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R >> endobj",
    "trailer << /Root 1 0 R >>",
    "%%EOF",
  ].join("\n"));
  assert.deepEqual(paginasOrdenadas(abrirDocumento(pdf)).map((p) => p.num), [3]);
});

test("sin `/Root` el catálogo se busca por su `/Type`, y sin catálogo no hay páginas", () => {
  const sinRoot = B("%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj\n%%EOF\n");
  assert.equal(catalogoDe(abrirDocumento(sinRoot)), 1);
  assert.equal(catalogoDe(abrirDocumento(B("%PDF-1.4\n%%EOF\n"))), null);
  assert.deepEqual(paginasOrdenadas(abrirDocumento(B("%PDF-1.4\n%%EOF\n"))), []);
});

test("`rectanguloDe` exige CUATRO números finitos: un rectángulo a medias es `null`", () => {
  assert.deepEqual(rectanguloDe("/MediaBox [0 0 612 792]", "MediaBox"), [0, 0, 612, 792]);
  assert.equal(rectanguloDe("/MediaBox [0 0 612]", "MediaBox"), null);
  assert.equal(rectanguloDe("/MediaBox [0 0 x 792]", "MediaBox"), null);
  assert.equal(rectanguloDe("<< >>", "MediaBox"), null);
});

test("`refsDe` acepta la ref suelta y el ARREGLO: una página puede tener su contenido partido", () => {
  assert.deepEqual(refsDe("/Contents 4 0 R", "Contents"), [4]);
  assert.deepEqual(refsDe("/Contents [4 0 R 5 0 R 6 0 R]", "Contents"), [4, 5, 6]);
  assert.deepEqual(refsDe("<< >>", "Contents"), []);
});
