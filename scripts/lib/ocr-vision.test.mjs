// Tests de ocr-vision. Lo que NO se testea acá es Vision (no es mío) ni un PDF real (no entra
// a un test, nunca). Lo que sí: que el ADAPTADOR devuelva la MISMA forma que los otros dos
// caminos, en las MISMAS unidades, y que lo que no se pudo ubicar no se invente.
// Correr: node --test scripts/lib/ocr-vision.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseVision, palabrasSinCaja, idiomaVision, MIN_ALTO_VISION } from "./ocr-vision.mjs";
import { agruparFilas } from "./pdf-estado.mjs";

const pagina = (palabras, extra = {}) =>
  JSON.stringify({ pagina: 1, ancho: 2550, alto: 3300, sinCaja: 0, palabras, ...extra });

test("§V-1 — LAS UNIDADES: píxeles del render a PUNTOS, dividiendo por dpi/72", () => {
  // 417 px a 300 dpi son 100.08 pt. Sin la división, `agruparFilas` (tol = 3.0 PUNTOS) vería
  // una tolerancia 4x más chica de la que corresponde y partiría cada fila en varias.
  const [pg] = parseVision(pagina([{ x: 417, y: 834, x2: 834, texto: "HOLA", conf: 92 }]), { dpi: 300 });
  assert.equal(Math.round(pg.palabras[0].x * 100) / 100, 100.08);
  assert.equal(Math.round(pg.palabras[0].y * 100) / 100, 200.16);
  assert.equal(Math.round(pg.palabras[0].x2 * 100) / 100, 200.16);
});

test("§V-2 — la MISMA agrupación a 72 y a 300 dpi: las páginas quedan métricamente idénticas", () => {
  const enPuntos = [
    { x: 10, y: 100, x2: 40, texto: "A", conf: 90 },
    { x: 50, y: 101, x2: 80, texto: "B", conf: 90 },
    { x: 10, y: 130, x2: 40, texto: "C", conf: 90 },
  ];
  const escalar = (k) => enPuntos.map((w) => ({ ...w, x: w.x * k, y: w.y * k, x2: w.x2 * k }));
  const a = agruparFilas(parseVision(pagina(escalar(1)), { dpi: 72 })[0].palabras);
  const b = agruparFilas(parseVision(pagina(escalar(300 / 72)), { dpi: 300 })[0].palabras);
  assert.deepEqual(a.map((f) => f.map((w) => w.texto)), [["A", "B"], ["C"]]);
  assert.deepEqual(b.map((f) => f.map((w) => w.texto)), a.map((f) => f.map((w) => w.texto)));
});

test("§V-3 — la CONFIANZA viaja, porque es lo único que separa 'el banco dice' de 'el motor cree'", () => {
  const [pg] = parseVision(pagina([{ x: 0, y: 0, x2: 10, texto: "X", conf: 43 }]), { dpi: 72 });
  assert.equal(pg.palabras[0].conf, 43);
  // sin confianza ⇒ null, JAMÁS un número inventado: un default alto vuelve confiable lo que
  // el motor no midió, que es el bug del placeholder otra vez.
  const [sin] = parseVision(pagina([{ x: 0, y: 0, x2: 10, texto: "X" }]), { dpi: 72 });
  assert.equal(sin.palabras[0].conf, null);
});

test("§V-4 — la forma es la MISMA que la de los otros dos caminos: {numero, palabras:[{x,y,x2,texto,conf}]}", () => {
  const [pg] = parseVision(pagina([{ x: 1, y: 2, x2: 3, texto: "X", conf: 9 }]), { dpi: 72 });
  assert.deepEqual(Object.keys(pg).sort(), ["numero", "palabras"]);
  assert.deepEqual(Object.keys(pg.palabras[0]).sort(), ["conf", "texto", "x", "x2", "y"]);
  assert.equal(pg.numero, 1);
});

test("§V-5 — varias páginas conservan su NÚMERO, y ése es el orden que fecha los movimientos", () => {
  const jsonl = [1, 2, 3].map((n) =>
    JSON.stringify({ pagina: n, ancho: 10, alto: 10, palabras: [{ x: 0, y: 0, x2: 1, texto: `p${n}`, conf: 50 }] })).join("\n");
  assert.deepEqual(parseVision(jsonl, { dpi: 72 }).map((p) => p.numero), [1, 2, 3]);
});

test("§V-6 — una palabra sin coordenadas NO entra con coordenadas inventadas", () => {
  const [pg] = parseVision(pagina([
    { x: 0, y: 0, x2: 10, texto: "BUENA", conf: 90 },
    { x: null, y: 0, x2: 10, texto: "SINX", conf: 90 },
    { x: 0, y: 0, x2: 10, texto: "   ", conf: 90 },
  ]), { dpi: 72 });
  assert.deepEqual(pg.palabras.map((w) => w.texto), ["BUENA"]);
});

test("§V-7 — `sinCaja` es un CONTEO y se puede leer: sin él, 'no se pudo ubicar' se ve igual que 'no había'", () => {
  const jsonl = [pagina([], { sinCaja: 3 }), pagina([], { sinCaja: 2 })].join("\n");
  assert.equal(palabrasSinCaja(jsonl), 5);
  assert.equal(palabrasSinCaja(""), 0);
});

test("§V-8 — una salida que no es JSON por línea FALLA, no devuelve una página vacía", () => {
  // Devolver `[]` acá diría "este PDF no tenía nada", que es la mentira tranquilizadora:
  // el motor puede haber muerto a media página.
  assert.throws(() => parseVision("{no soy json}"), /no es JSON/);
  assert.throws(() => parseVision(JSON.stringify({ pagina: 1 })), /palabras/);
});

test("§V-9 — el IDIOMA es un mapa CERRADO: lo que no está NIEGA, no adivina", () => {
  assert.equal(idiomaVision("spa"), "es-ES");
  assert.equal(idiomaVision("eng"), "en-US");
  // Adivinar un código de idioma cambia en silencio qué modelo lee el documento, y el repo ya
  // midió que el idioma cambia lo leído (LANG_OCR).
  assert.equal(idiomaVision("deu"), null);
  assert.equal(idiomaVision(undefined), null);
  assert.equal(idiomaVision("es-ES"), null, "el mapa va de códigos de tesseract a BCP-47, no al revés");
});

test("§V-10 — MIN_ALTO_VISION deja pasar el CUERPO de un estado, no sólo el encabezado", () => {
  // El default de Vision (1/32) sobre una carta a 300 dpi descarta todo lo que mida menos de
  // ~24 pt: el desglose se imprime a ~7 pt, así que devolvería el titular y nada más — y eso
  // se leería como "Vision no ve el desglose", que es justo la conclusión que hay que poder
  // emitir con honestidad.
  const altoPx = 3300;
  const cuerpoPt = 7, escala = 300 / 72;
  assert.ok(MIN_ALTO_VISION * altoPx < cuerpoPt * escala,
    "el mínimo recorta el cuerpo del documento: se estaría midiendo el parámetro, no el motor");
  assert.ok(MIN_ALTO_VISION < 1 / 32, "no es más restrictivo que el default de Vision");
});
