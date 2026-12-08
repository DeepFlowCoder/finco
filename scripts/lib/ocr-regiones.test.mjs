// Tests de ocr-regiones. Páginas SINTÉTICAS — ni un PDF real, ni tesseract.
//
// Lo que se falsea acá no es "¿combina dos listas?" sino las creencias de las que depende que
// combinar dos lecturas del MISMO documento no fabrique datos:
//   1. LA PARTICIÓN. Dentro de la banda mandan las palabras de la región; fuera, las del
//      fondo. Si las dos aportaran, la misma fila impresa entraría DOS VECES y su importe se
//      sumaría dos veces: el cuadre saldría `sobra` y se diagnosticaría la silueta durante
//      días mientras el defecto está en la combinación.
//   2. Una región NO puede arrastrar palabras de fuera de SU banda (el duplicado por la
//      puerta de atrás).
//   3. Las bandas que se solapan se RECHAZAN, no se desempatan: elegir en silencio cuál manda
//      es el defecto que este módulo existe para hacer imposible.
//   4. El MARGEN de `bandaDeFilas` es lo que absorbe la deriva vertical entre dos lecturas.
//      Sin él, los renglones que la región vino a reemplazar sobreviven en el fondo.
// Correr: node --test scripts/lib/ocr-regiones.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { combinarPorRegion, bandaDeFilas } from "./ocr-regiones.mjs";
import { agruparFilas } from "./pdf-estado.mjs";

const w = (texto, y, x = 100, ancho = 40) => ({ x, y, x2: x + ancho, texto, conf: 90 });
const pagina = (numero, palabras) => ({ numero, palabras });
const textos = (pg) => pg.palabras.map((p) => p.texto);

test("sin regiones, el fondo pasa tal cual", () => {
  const fondo = [pagina(1, [w("A", 10), w("B", 20)])];
  assert.deepEqual(combinarPorRegion(fondo).map(textos), [["A", "B"]]);
  assert.deepEqual(combinarPorRegion(fondo, []).map(textos), [["A", "B"]]);
});

test("ROJO→VERDE: la región REEMPLAZA su banda — la fila del fondo no sobrevive", () => {
  // El bug que este test impide: si el fondo aportara dentro de la banda, la misma fila
  // impresa entra dos veces y su importe se suma dos veces. `sobra` es indistinguible de
  // una sobre-captura de silueta, así que el diagnóstico apuntaría al lugar equivocado.
  const fondo = [pagina(1, [w("arriba", 10), w("fondo-en-banda", 50), w("abajo", 90)])];
  const regiones = [{ numero: 1, y0: 40, y1: 60, palabras: [w("region", 50)] }];
  assert.deepEqual(combinarPorRegion(fondo, regiones).map(textos), [["arriba", "region", "abajo"]]);
});

test("una región NO arrastra palabras de fuera de SU banda", () => {
  const fondo = [pagina(1, [w("fondo-arriba", 10), w("fondo-abajo", 90)])];
  const regiones = [{ numero: 1, y0: 40, y1: 60, palabras: [w("dentro", 50), w("fuera", 95)] }];
  const out = combinarPorRegion(fondo, regiones);
  assert.deepEqual(out.map(textos), [["fondo-arriba", "dentro", "fondo-abajo"]]);
  assert.ok(!textos(out[0]).includes("fuera"), "la región metió una palabra fuera de su banda");
});

test("la banda es CERRADA en los dos extremos y el fondo cede el borde", () => {
  const fondo = [pagina(1, [w("borde-sup", 40), w("borde-inf", 60), w("justo-fuera", 60.5)])];
  const regiones = [{ numero: 1, y0: 40, y1: 60, palabras: [w("r-sup", 40), w("r-inf", 60)] }];
  assert.deepEqual(combinarPorRegion(fondo, regiones).map(textos), [["r-sup", "r-inf", "justo-fuera"]]);
});

test("varias regiones DISJUNTAS en la misma página, cada una en lo suyo", () => {
  const fondo = [pagina(1, [w("f10", 10), w("f50", 50), w("f90", 90)])];
  const regiones = [
    { numero: 1, y0: 5, y1: 15, palabras: [w("r10", 10)] },
    { numero: 1, y0: 85, y1: 95, palabras: [w("r90", 90)] },
  ];
  assert.deepEqual(combinarPorRegion(fondo, regiones).map(textos), [["r10", "f50", "r90"]]);
});

test("cada página resuelve la suya: una región de la p2 no toca la p1", () => {
  const fondo = [pagina(1, [w("p1", 50)]), pagina(2, [w("p2", 50)])];
  const regiones = [{ numero: 2, y0: 40, y1: 60, palabras: [w("r-p2", 50)] }];
  assert.deepEqual(combinarPorRegion(fondo, regiones).map(textos), [["p1"], ["r-p2"]]);
});

test("FAIL-CLOSED: dos regiones que se solapan se RECHAZAN, no se desempatan", () => {
  const fondo = [pagina(1, [w("f", 50)])];
  const regiones = [
    { numero: 1, y0: 40, y1: 60, palabras: [w("a", 50)] },
    { numero: 1, y0: 55, y1: 70, palabras: [w("b", 60)] },
  ];
  assert.throws(() => combinarPorRegion(fondo, regiones), (e) => e.codigo === "regiones-solapadas");
});

test("FAIL-CLOSED: una banda invertida se RECHAZA (no descartaría nada y se perdería la región)", () => {
  const fondo = [pagina(1, [w("f", 50)])];
  assert.throws(
    () => combinarPorRegion(fondo, [{ numero: 1, y0: 60, y1: 40, palabras: [w("a", 50)] }]),
    (e) => e.codigo === "region-invertida",
  );
});

test("FAIL-CLOSED: una región de una página que el fondo no trae se RECHAZA", () => {
  // Dos lecturas de documentos distintos: si esto pasara callado, la región se perdería y la
  // salida parecería una lectura simple correcta.
  const fondo = [pagina(1, [w("f", 50)])];
  assert.throws(
    () => combinarPorRegion(fondo, [{ numero: 7, y0: 40, y1: 60, palabras: [w("a", 50)] }]),
    (e) => e.codigo === "region-sin-pagina",
  );
});

test("la salida sale ordenada por (y, x): dos corridas comparables", () => {
  const fondo = [pagina(1, [w("f90", 90), w("f10", 10)])];
  const regiones = [{ numero: 1, y0: 45, y1: 55, palabras: [w("r50b", 50, 200), w("r50a", 50, 100)] }];
  assert.deepEqual(combinarPorRegion(fondo, regiones).map(textos), [["f10", "r50a", "r50b", "f90"]]);
});

test("las palabras conservan su forma entera (conf incluida): río abajo no se entera", () => {
  const fondo = [pagina(1, [w("f", 10)])];
  const regiones = [{ numero: 1, y0: 45, y1: 55, palabras: [{ x: 1, y: 50, x2: 9, texto: "r", conf: 42 }] }];
  const [pg] = combinarPorRegion(fondo, regiones);
  assert.deepEqual(pg.palabras.find((p) => p.texto === "r"), { x: 1, y: 50, x2: 9, texto: "r", conf: 42 });
});

// ── bandaDeFilas ───────────────────────────────────────────────────────────────────────
test("bandaDeFilas cubre de la primera a la última fila", () => {
  const filas = agruparFilas([w("a", 100), w("b", 100, 200), w("c", 140)]);
  assert.deepEqual(bandaDeFilas(filas), { y0: 100, y1: 140 });
});

test("ROJO→VERDE: el MARGEN es lo que absorbe la deriva entre dos lecturas", () => {
  // Medido sobre los 8 estados de HSBC: la misma fila impresa cae hasta 5 pt más abajo en la
  // otra lectura. Con margen 0 esa copia sobrevive en el fondo y la fila entra DOS veces.
  const filas = agruparFilas([w("bloque", 100), w("bloque", 140)]);
  const b = bandaDeFilas(filas, 6);
  assert.deepEqual(b, { y0: 94, y1: 146 });
  const fondo = [pagina(1, [w("copia-derivada", 145)])];
  const out = combinarPorRegion(fondo, [{ numero: 1, ...b, palabras: [w("region", 140)] }]);
  assert.deepEqual(out.map(textos), [["region"]], "la copia derivada del fondo sobrevivió dentro de la banda");
});

test("bandaDeFilas sin filas devuelve null (no una banda vacía que no descarte nada)", () => {
  assert.equal(bandaDeFilas([]), null);
  assert.equal(bandaDeFilas(null), null);
});

// ── SPEC-F2§B11-COLUMNA — una región puede ser un RECTÁNGULO ────────────────────────────────
// La relectura de la columna de importes manda sólo dentro de la COLUMNA: a su izquierda, en el
// mismo renglón, la fecha y la descripción siguen siendo las del fondo.

test("RECT · un rectángulo reemplaza SÓLO su columna: el resto del renglón es del fondo", () => {
  const fondo = [pagina(1, [w("fecha", 50, 40), w("desc", 50, 200), w("monto-fondo", 50, 530), w("abajo", 90, 530)])];
  const regiones = [{ numero: 1, y0: 40, y1: 60, x0: 490, x1: 584, palabras: [w("monto-recorte", 50.4, 530)] }];
  assert.deepEqual(combinarPorRegion(fondo, regiones).map(textos), [["fecha", "desc", "monto-recorte", "abajo"]]);
});

test("RECT · en `x` manda el CENTRO de la palabra: una que asoma no se parte ni se duplica", () => {
  // centro de "asoma" = 480 + 20 = 500 ⇒ adentro; centro de "afuera" = 450 + 20 = 470 ⇒ afuera.
  const fondo = [pagina(1, [w("asoma", 50, 480), w("afuera", 50, 450)])];
  const regiones = [{ numero: 1, y0: 40, y1: 60, x0: 490, x1: 584, palabras: [w("r-afuera", 50, 450), w("r-dentro", 50, 520)] }];
  assert.deepEqual(combinarPorRegion(fondo, regiones).map(textos), [["afuera", "r-dentro"]]);
});

test("RECT · dos rectángulos a la misma altura en columnas distintas NO se solapan; en la misma, sí", () => {
  const fondo = [pagina(1, [w("f", 50)])];
  const izq = { numero: 1, y0: 40, y1: 60, x0: 0, x1: 100, palabras: [] };
  const der = { numero: 1, y0: 40, y1: 60, x0: 200, x1: 300, palabras: [] };
  assert.doesNotThrow(() => combinarPorRegion(fondo, [izq, der]));
  assert.throws(() => combinarPorRegion(fondo, [izq, { ...der, x0: 90 }]), (e) => e.codigo === "regiones-solapadas");
  // una BANDA (sin x) se solapa con cualquier rectángulo de su altura
  assert.throws(() => combinarPorRegion(fondo, [izq, { numero: 1, y0: 50, y1: 70, palabras: [] }]), (e) => e.codigo === "regiones-solapadas");
});

test("RECT · un rectángulo invertido en `x` se RECHAZA, como la banda invertida", () => {
  const fondo = [pagina(1, [w("f", 50)])];
  assert.throws(() => combinarPorRegion(fondo, [{ numero: 1, y0: 40, y1: 60, x0: 300, x1: 200, palabras: [] }]),
    (e) => e.codigo === "region-invertida");
});

test("RECT · una BANDA sigue sin preguntar la `x` (los llamadores de §H1 no cambian ni un byte)", () => {
  const sinX = { y: 50, texto: "sin-x" }; // una palabra sin caja horizontal: la banda la toma igual
  const fondo = [pagina(1, [w("f", 50)])];
  const out = combinarPorRegion(fondo, [{ numero: 1, y0: 40, y1: 60, palabras: [sinX] }]);
  assert.deepEqual(out.map(textos), [["sin-x"]]);
});
