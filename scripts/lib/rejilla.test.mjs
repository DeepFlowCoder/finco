// rejilla — de las rayas a la tabla, y las dos preguntas que una raya puede contestar.
//
// El material son rayas escritas a mano en el marco de las palabras (puntos, origen arriba a la
// izquierda). No hace falta un PDF: lo que este módulo decide es geometría, y la geometría se
// escribe.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fusionarColineales, rejillasDePagina, mismaFirmaDeColumnas, dentroDeLaRejilla,
  encuentrosConLaTinta, palabrasEnCeldas, distanciaDeEjeAVertical,
  MIN_COLUMNAS_DE_REJILLA, MIN_RENGLONES_DE_REJILLA, MAX_HUECO_DE_UNION,
} from "./rejilla.mjs";

const H = (x, y, x2, g = 0.5) => ({ x, y: y - g / 2, x2, y2: y + g / 2, orientacion: "horizontal", via: "trazo" });
const V = (x, y, y2, g = 0.5) => ({ x: x - g / 2, y, x2: x + g / 2, y2, orientacion: "vertical", via: "trazo" });
const W = (x, y, x2) => ({ x, y, x2, texto: "x" });

/** Una rejilla de 4 columnas y 4 renglones entre y=100 y y=160. */
function tablaDibujada({ x0 = 44, x1 = 584, y0 = 100, y1 = 160, cols = [44, 150, 300, 584] } = {}) {
  const rayas = [];
  for (let y = y0; y <= y1; y += 20) rayas.push(H(x0, y, x1));
  for (const x of cols) rayas.push(V(x, y0, y1));
  return rayas;
}

// ─── la fusión, que es el primer paso y no una optimización ──────────────────

test("las colineales que se tocan se FUNDEN: una tabla con bordes por CELDA llega en pedazos", () => {
  // Sin fundirlos ni un segmento alcanza el largo de la tabla y la rejilla no existe. Es el caso
  // NORMAL de una tabla con bordes por celda, no una rareza.
  const pedazos = [V(300, 100, 120), V(300, 120, 140), V(300, 140, 160)];
  const [v] = fusionarColineales(pedazos);
  assert.equal(v.y, 100);
  assert.equal(v.y2, 160);
  assert.equal(v.piezas, 3);
});

test("un hueco MAYOR que `MAX_HUECO_DE_UNION` no funde: son dos rayas, no una partida", () => {
  const sueltas = fusionarColineales([V(300, 100, 120), V(300, 120 + MAX_HUECO_DE_UNION + 1, 160)]);
  assert.equal(sueltas.length, 2);
});

test("dos rayas en la misma `y` pero en tramos lejanos de `x` NO se funden", () => {
  assert.equal(fusionarColineales([H(44, 100, 100), H(300, 100, 400)]).length, 2);
});

// ─── qué es una rejilla ──────────────────────────────────────────────────────

test("una rejilla sale de su COSTADO: la vertical más larga declara dónde empieza y acaba", () => {
  const [r] = rejillasDePagina(tablaDibujada());
  assert.equal(r.x, 44 - 0.25);
  assert.equal(r.x2, 584 + 0.25);
  assert.ok(Math.abs(r.y - 100) < 1 && Math.abs(r.y2 - 160) < 1);
  assert.equal(r.columnas.length, 4);
  assert.equal(r.renglones, 4);
});

test("DOS verticales son una CAJA, no una tabla: se rechaza", () => {
  // Un recuadro de aviso, el marco de un logo, el borde de la página. Tres significa que el
  // documento dibujó al menos UNA división interna.
  assert.equal(MIN_COLUMNAS_DE_REJILLA, 3);
  assert.deepEqual(rejillasDePagina(tablaDibujada({ cols: [44, 584] })), []);
});

test("sin `MIN_RENGLONES_DE_REJILLA` horizontales que la crucen, no hay tabla", () => {
  assert.equal(MIN_RENGLONES_DE_REJILLA, 3);
  const rayas = [...tablaDibujada().filter((r) => r.orientacion === "vertical"), H(44, 100, 584), H(44, 120, 584)];
  assert.deepEqual(rejillasDePagina(rayas), []);
});

test("una horizontal que sólo ROZA la caja no la corrobora: es de otra tabla o del pie de página", () => {
  const verticales = tablaDibujada().filter((r) => r.orientacion === "vertical");
  const rozan = [H(44, 100, 60), H(44, 120, 60), H(44, 140, 60), H(44, 160, 60)];
  assert.deepEqual(rejillasDePagina([...verticales, ...rozan]), []);
});

test("dos tablas en una página salen como DOS rejillas, de arriba abajo", () => {
  const rs = rejillasDePagina([
    ...tablaDibujada({ y0: 100, y1: 160 }),
    ...tablaDibujada({ y0: 240, y1: 300, cols: [44, 120, 240, 400, 584] }),
  ]);
  assert.equal(rs.length, 2);
  assert.ok(rs[0].y < rs[1].y);
  assert.equal(rs[0].columnas.length, 4);
  assert.equal(rs[1].columnas.length, 5);
});

// ─── la firma de columnas ────────────────────────────────────────────────────

test("la firma de columnas distingue una CONTINUACIÓN de otra sección", () => {
  // Una tabla que sigue en la página siguiente reimprime sus columnas en las mismas `x`; la
  // sección A MESES las pone en otras, porque trae una columna más (FOLIO).
  const [a] = rejillasDePagina(tablaDibujada());
  const [b] = rejillasDePagina(tablaDibujada({ y0: 40, y1: 100 }));
  const [c] = rejillasDePagina(tablaDibujada({ cols: [44, 120, 240, 400, 584] }));
  assert.equal(mismaFirmaDeColumnas(a, b), true, "misma tabla, otra página");
  assert.equal(mismaFirmaDeColumnas(a, c), false, "otra sección");
});

test("la firma se compara con holgura TIPOGRÁFICA, no con una de OCR: estas `x` no se leyeron", () => {
  const [a] = rejillasDePagina(tablaDibujada());
  const [b] = rejillasDePagina(tablaDibujada({ cols: [44, 150, 300, 584].map((x) => x + 3) }));
  assert.equal(mismaFirmaDeColumnas(a, b), false, "3 pt ya son otras columnas");
});

// ─── (a) ¿la raya estorba? ───────────────────────────────────────────────────

test("(a) contra una VERTICAL la respuesta es EXACTA y no necesita el alto de la palabra", () => {
  // Es la mitad que importa: el daño de hsbc que 0129 midió (`[$1,234.00`, y un DÍGITO pegado
  // antes del `$`) es el borde IZQUIERDO de la celda, o sea una vertical.
  const rayas = [V(300, 90, 200)];
  const e = encuentrosConLaTinta(rayas, [W(280, 120, 320), W(310, 120, 350)]);
  assert.equal(e.cruzadas, 1, "la primera palabra tiene la raya por dentro");
  assert.equal(e.limpias, 1);
});

test("(a) una vertical de OTRA banda no le pasa por encima a nadie", () => {
  const e = encuentrosConLaTinta([V(300, 400, 500)], [W(280, 120, 320)]);
  assert.equal(e.cruzadas, 0);
  assert.equal(e.limpias, 1);
});

test("(a) PEGADA es una clase aparte de CRUZADA: son dos daños distintos con la misma cura", () => {
  const e = encuentrosConLaTinta([V(300, 90, 200)], [W(301, 120, 350)]);
  assert.equal(e.cruzadas, 0);
  assert.equal(e.pegadas, 1);
});

test("(a) las HORIZONTALES se rinden como DISTANCIA, jamás como veredicto", () => {
  // Una palabra de este repo no guarda el alto de su tinta, así que «la raya de abajo la toca»
  // no se puede afirmar. La primera versión lo afirmaba leyendo un `y2` inexistente y devolvía
  // CERO tocadas sobre un documento con rayas: el instrumento mintiendo hacia lo tranquilizador.
  const e = encuentrosConLaTinta([H(44, 101, 584), H(44, 140, 584)], [W(100, 100, 200), W(100, 136, 200)]);
  assert.equal(e.horizontal["0-2"], 1, "a 1 pt del tope de la tinta");
  assert.equal(e.horizontal["2-6"], 1, "a 4 pt");
  assert.equal(e.horizontal["6+"], 0);
});

test("(a) una palabra sin ninguna horizontal que comparta su `x` se cuenta aparte, no como lejana", () => {
  const e = encuentrosConLaTinta([H(400, 101, 584)], [W(100, 100, 200)]);
  assert.equal(e.horizontal.sin_horizontal, 1);
  assert.equal(e.horizontal["6+"], 0);
});

test("(a) se cuentan PALABRAS, no encuentros: tres rayas sobre una palabra son UNA dañada", () => {
  const e = encuentrosConLaTinta([V(300, 90, 200), V(310, 90, 200), V(320, 90, 200)], [W(280, 120, 350)]);
  assert.equal(e.cruzadas, 1);
  assert.equal(e.palabras, 1);
});

// ─── (b) ¿la raya informa? ───────────────────────────────────────────────────

test("(b) una palabra que cabe entre dos verticales está EN una celda", () => {
  const [r] = rejillasDePagina(tablaDibujada());
  const c = palabrasEnCeldas(r, [W(60, 110, 140), W(160, 110, 290)]);
  assert.equal(c.dentro, 2);
  assert.equal(c.en_celda, 2);
  assert.equal(c.cruzan_columna, 0);
});

test("(b) una palabra que atraviesa una vertical NO está en ninguna celda", () => {
  const [r] = rejillasDePagina(tablaDibujada());
  const c = palabrasEnCeldas(r, [W(120, 110, 200)]);
  assert.equal(c.cruzan_columna, 1);
  assert.equal(c.en_celda, 0);
});

test("(b) sólo se pregunta por las palabras DENTRO de la rejilla: a las de afuera es otra pregunta", () => {
  const [r] = rejillasDePagina(tablaDibujada());
  const c = palabrasEnCeldas(r, [W(60, 110, 140), W(60, 400, 140)]);
  assert.equal(c.dentro, 1);
});

test("(b) la distancia de un eje a su vertical se rinde en CUBETAS, no como un sí/no", () => {
  // Un eje de alineación DERECHA es el borde de la TINTA; el de la CELDA está unos puntos más a
  // la derecha, y cuántos lo decide el relleno de ese banco. Escribir ese relleno como constante
  // contestó «ninguna columna del texto tiene raya que la cierre» sobre una tabla dibujada entera.
  const rayas = tablaDibujada();
  assert.deepEqual(distanciaDeEjeAVertical([583], rayas), { "0-2": 1, "2-8": 0, "8+": 0, ninguna: 0 });
  assert.deepEqual(distanciaDeEjeAVertical([578], rayas), { "0-2": 0, "2-8": 1, "8+": 0, ninguna: 0 });
  assert.deepEqual(distanciaDeEjeAVertical([560], rayas), { "0-2": 0, "2-8": 0, "8+": 1, ninguna: 0 });
});

test("(b) un eje a la derecha de TODAS las verticales no se empareja con la de atrás", () => {
  assert.deepEqual(distanciaDeEjeAVertical([600], tablaDibujada()),
    { "0-2": 0, "2-8": 0, "8+": 0, ninguna: 1 });
});

test("`dentroDeLaRejilla` es exacto en `x` y compara el TOPE en `y`", () => {
  const [r] = rejillasDePagina(tablaDibujada());
  assert.equal(dentroDeLaRejilla(r, W(60, 110, 140)), true);
  assert.equal(dentroDeLaRejilla(r, W(60, 170, 140)), false);
  assert.equal(dentroDeLaRejilla(r, W(20, 110, 140)), false, "empieza antes del borde izquierdo");
});
