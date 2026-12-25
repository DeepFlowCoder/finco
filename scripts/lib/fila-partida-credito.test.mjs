// fila-partida-credito.test — SPEC-F2§B11-PARTIDA: la fila de `santander-crédito` partida en DOS
// bandas, con la pieza que le falta (el importe, a veces con la descripción) en la banda de ARRIBA
// de sus fechas, se reúne SÓLO si la tabla que el banco DIBUJA lo autoriza: las dos mitades caben
// en MEDIA celda y llenan columnas DISJUNTAS. Nunca por el cuadre: el cuadre sigue siendo el juez.
//
// Material 100% SINTÉTICO:
//   · `estado-santander-credito-fila-partida.xhtml` — las DOS formas medidas en la lectura Vision
//     600 (Unique Rewards 2026-07: `$ importe` arriba de fechas+descripción; likeu 2026-08:
//     descripción y `$ importe` arriba de las dos fechas solas). Cifras y comercios inventados.
//   · `estado-santander-credito-dos-renglones.xhtml` — la NEGATIVA: dos renglones legítimos, cada
//     uno en su celda (uno perdió las fechas, el otro descripción e importe), que una unión sin
//     geometría pegaría en un cargo falso.
//
// LO QUE ESTE ARCHIVO TIENE QUE PODER PONER ROJO:
//   · que la fila partida vuelva a perderse (el defecto);
//   · que se unan dos renglones a UNA celda de distancia (la negativa);
//   · que se unan piezas que comparten columna, o una pieza con dos dueños posibles;
//   · que se reúna sin la tabla dibujada (ciego no es verde);
//   · que una lectura de hoy cambie (barrido sobre TODAS las fixtures de crédito);
//   · que el sondeo deje de leer como el extractor (su cruce de candidatas).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  parsePaginas, PERFILES, agruparFilas, extraerMovimientos, reunirPiezaDeArriba, mitadesDeUnRenglon,
  parseFechaSantanderCredito,
} from "./pdf-estado.mjs";
import { rayasDelPdf } from "./pdf-rayas.mjs";
import { estadoDeLectura } from "./reforzar-lectura.mjs";
import { sondearEstado } from "./sondeo-credito.mjs";
import { fuenteDeLaParte } from "../../tests/herramientas/fuente-ingesta-pdf.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, "..", "..", "tests", "fixtures", "pdf-estado");
const leer = (n) => readFileSync(join(FIX, n), "utf8");
const PARTIDA = leer("estado-santander-credito-fila-partida.xhtml");
const DOS = leer("estado-santander-credito-dos-renglones.xhtml");
const perfil = PERFILES["santander-crédito"];
/** El perfil SIN la reunión: así leía `main` antes de §B11-PARTIDA. */
const ANTES = (() => { const p = { ...perfil }; delete p.reunirPartidas; return p; })();

/** Las páginas CON su capa vectorial, por el camino real: fixture → PDF → `rayasDelPdf`. */
function conRayas(fuente, { rayasEnForma = false } = {}) {
  const paginas = parsePaginas(fuente);
  const inf = rayasDelPdf(pdfDeTexto(parseFixture(fuente), { rayasEnForma }));
  for (const pg of paginas) {
    const g = inf.paginas.find((p) => p.numero === pg.numero);
    if (g && g.ok) pg.rayas = g.rayas;
  }
  return paginas;
}
const lectura = (pgs, p = perfil) => estadoDeLectura(pgs, p, "2026-07");
const sinMeta = (filas) => filas.map(({ ref, ...f }) => ({ ref, ...f }));

// ─── el defecto y su cura, por la cadena de lectura entera ─────────────────────────────────────

test("PARTIDA-1 · ANTES: las dos filas partidas se pierden EN SILENCIO (ni omitidas ni perdidas)", () => {
  const e = lectura(conRayas(PARTIDA), ANTES);
  assert.equal(e.extraccion.ok, true);
  assert.equal(e.extraccion.filas.length, 4, "faltan las dos filas partidas");
  assert.deepEqual(e.extraccion.omitidas.map((o) => o.motivo), ["fuera-del-detalle-cuadrable"],
    "…y nada dice que se omitieron (la única omitida es la sección a meses, después del pie)");
  assert.equal(e.extraccion.perdidas.length, 0, "…ni que se perdieron");
  assert.equal(e.verificacion.ok, false);
  assert.deepEqual([e.lados.cargos, e.lados.pagos], ["falta", "cuadra"], "la firma del caso real: cargos corto");
});

test("PARTIDA-2 · DESPUÉS: las dos filas vuelven y el mes CUADRA EXACTO por los dos lados", () => {
  const e = lectura(conRayas(PARTIDA));
  assert.equal(e.extraccion.ok, true);
  assert.equal(e.extraccion.filas.length, 6);
  assert.equal(e.verificacion.ok, true, "cuadra exacto");
  assert.equal(e.verificacion.direccion, "cuadra");
  assert.deepEqual([e.lados.cargos, e.lados.pagos], ["cuadra", "cuadra"]);
  assert.equal(e.extraccion.meta.filas_reunidas, 2);
  assert.deepEqual(e.extraccion.meta.reunidas_hacia, { abajo: 0, arriba: 2 }, "las dos, con la pieza ARRIBA");
  assert.equal(e.extraccion.meta.filas_partidas_sin_reunir, 0);
  // La forma de Unique Rewards: `$ importe` arriba de fechas+descripción.
  // (El `$` queda en la descripción, como en TODA fila impresa `$ importe`: el lector no cambió.)
  const u = e.extraccion.filas.find((f) => f.descripcion === "TIENDA SINTETICA CUATRO $");
  assert.ok(u, "la fila de la forma 1 es candidata, con su descripción entera");
  assert.equal(u.fecha, "2026-07-13", "la fecha es la de su PRIMER token: la banda que abre es la cabeza");
  assert.equal(u.monto_centavos, -130000, "el importe es el de su pieza, como CARGO");
  // La forma de likeu: descripción y `$ importe` arriba de las DOS fechas solas.
  const l = e.extraccion.filas.find((f) => f.descripcion === "SUPER SINTETICO $");
  assert.ok(l, "la fila de la forma 2 es candidata, y la descripción se lee en ORDEN (por x)");
  assert.equal(l.fecha, "2026-07-15");
  assert.equal(l.monto_centavos, -25000);
});

test("PARTIDA-3 · la `ref` de una fila reunida es la de la banda que ABRE (la de sus fechas)", () => {
  const pgs = conRayas(PARTIDA);
  const e = lectura(pgs);
  const bandas = agruparFilas(pgs.find((p) => p.numero === 2).palabras);
  for (const f of e.extraccion.filas.filter((x) => ["TIENDA SINTETICA CUATRO $", "SUPER SINTETICO $"].includes(x.descripcion))) {
    const idx = Number(f.ref.split(":")[1]) - 1;
    assert.ok(parseFechaSantanderCredito(bandas[idx][0].texto), `${f.ref} es la banda de la fecha`);
    assert.ok(!bandas[idx - 1].some((w) => parseFechaSantanderCredito(w.texto)), "…y la de encima, la pieza sin fecha");
  }
});

test("PARTIDA-4 · las rayas DENTRO de un `Do` (la forma del documento real) dan lo MISMO", () => {
  const a = lectura(conRayas(PARTIDA));
  const b = lectura(conRayas(PARTIDA, { rayasEnForma: true }));
  assert.deepEqual(sinMeta(b.extraccion.filas), sinMeta(a.extraccion.filas));
  assert.equal(b.verificacion.ok, true);
});

// ─── las negativas ───────────────────────────────────────────────────────────────────────────

test("NEG-1 · DOS RENGLONES LEGÍTIMOS a una celda de distancia NO se unen (y se cuenta por qué)", () => {
  const pgs = conRayas(DOS);
  const e = lectura(pgs);
  // El control de que la negativa tiene dientes: la unión sí pasaría el predicado de fila. Sin
  // esto, la negativa podría estar pasando porque el predicado la rechaza, no la geometría.
  const bandas = agruparFilas(pgs.find((p) => p.numero === 2).palabras);
  const iB = bandas.findIndex((b) => b.length === 2 && b.every((w) => parseFechaSantanderCredito(w.texto)));
  assert.ok(iB > 0, "el renglón B (sus dos fechas solas) existe");
  const union = [...bandas[iB], ...bandas[iB - 1]].sort((a, b) => a.x - b.x).map((w) => w.texto);
  assert.equal(perfil.esMovimiento(union), true, "control: la unión de A y B PASARÍA el predicado de fila");
  // …y aun así no se une, porque A y B están a UNA celda.
  assert.equal(e.extraccion.meta.filas_reunidas, 0);
  assert.deepEqual(e.extraccion.meta.motivos_de_fila_partida, { "a-mas-de-media-celda": 1 });
  assert.equal(e.extraccion.filas.some((f) => f.fecha === "2026-07-15"), false,
    "no se fabrica un cargo con las fechas de B y el importe de A");
  assert.deepEqual(sinMeta(e.extraccion.filas), sinMeta(lectura(pgs, ANTES).extraccion.filas),
    "la lectura sale IDÉNTICA a la de antes");
  assert.equal(e.verificacion.ok, false, "el mes sigue sin cuadrar: le faltan dos cargos de verdad");
});

test("NEG-2 · SIN la tabla dibujada no hay evidencia: no se reúne nada (ciego no es verde)", () => {
  const sin = parsePaginas(PARTIDA);
  assert.ok(sin.every((pg) => !pg.rayas), "control: sin capa vectorial");
  const e = lectura(sin);
  assert.equal(e.extraccion.meta.filas_reunidas, 0);
  assert.deepEqual(e.extraccion.meta.motivos_de_fila_partida, { "sin-rejilla": 2 });
  assert.deepEqual(sinMeta(e.extraccion.filas), sinMeta(lectura(sin, ANTES).extraccion.filas));
});

// ─── la regla, pieza por pieza, sobre bandas armadas a mano ─────────────────────────────────
// Una rejilla de tres columnas (fechas · descripción · importe) y celdas de 12 pt.
const RAYAS = [
  ...[100, 112, 124, 136, 148].map((y) => ({ orientacion: "horizontal", x: 40, x2: 580, y: y - 0.3, y2: y + 0.3 })),
  ...[40, 140, 480, 580].map((x) => ({ orientacion: "vertical", x: x - 0.3, x2: x + 0.3, y: 100, y2: 148 })),
];
const W = (x, y, x2, texto) => ({ x, y, x2, texto });
const fechas = (y) => [W(44, y, 90, "13-Jul-2026"), W(92, y, 138, "14-Jul-2026")];
const desc = (y) => [W(150, y, 200, "TIENDA"), W(204, y, 260, "SINTETICA")];
const importe = (y) => [W(520, y, 526, "$"), W(530, y, 576, "1,300.00")];
const completa = (y) => [...fechas(y), ...desc(y), ...importe(y)];
const jueces = {
  seLee: (fila) => perfil.esMovimiento(fila.map((w) => w.texto)),
  abreMovimiento: (tokens) => !!parseFechaSantanderCredito(tokens[0]),
  rayas: RAYAS,
};

test("REGLA-1 · la forma medida se reúne: pieza ARRIBA, a menos de media celda, columnas disjuntas", () => {
  const filas = [completa(102), importe(110.6), [...fechas(114), ...desc(114)], completa(126)];
  const r = reunirPiezaDeArriba(filas, 2, jueces);
  assert.equal(r.ok, true);
  assert.equal(r.hacia, "arriba");
  assert.deepEqual(r.palabras.map((w) => w.texto),
    ["13-Jul-2026", "14-Jul-2026", "TIENDA", "SINTETICA", "$", "1,300.00"], "se lee por columnas, fechas al frente");
});

test("REGLA-2 · lo que el perfil YA lee no pasa por acá, ni la banda que no abre un renglón", () => {
  const filas = [importe(110.6), completa(114), importe(122.6), desc(126)];
  assert.equal(reunirPiezaDeArriba(filas, 1, jueces), null, "una fila completa no se toca");
  assert.equal(reunirPiezaDeArriba(filas, 3, jueces), null, "una banda sin fecha al frente no reúne nada");
  assert.equal(reunirPiezaDeArriba(filas, 0, jueces), null, "la pieza misma tampoco");
});

test("REGLA-3 · una pieza que no completa el renglón, o que ABRE otro, no es pieza: `no-se-completo`", () => {
  assert.deepEqual(reunirPiezaDeArriba([desc(110.6), fechas(114)], 1, jueces), { ok: false, motivo: "no-se-completo" });
  assert.deepEqual(reunirPiezaDeArriba([[...fechas(102), ...desc(102)], [...fechas(114), ...desc(114)]], 1, jueces),
    { ok: false, motivo: "no-se-completo" }, "la banda de arriba ABRE su propio renglón: no se le roba nada");
  assert.deepEqual(reunirPiezaDeArriba([[...fechas(114), ...desc(114)]], 0, jueces),
    { ok: false, motivo: "no-se-completo" }, "sin banda de arriba");
});

test("REGLA-4 · SÓLO hacia arriba: la pieza de ABAJO no se mira (la dirección no medida)", () => {
  const filas = [completa(102), [...fechas(114), ...desc(114)], importe(117.4)];
  assert.deepEqual(reunirPiezaDeArriba(filas, 1, jueces), { ok: false, motivo: "no-se-completo" });
});

test("REGLA-5 · a media celda o más son DOS renglones: `a-mas-de-media-celda`", () => {
  // celda de 12 ⇒ media = 6. La pieza a 6.0 pt ya no es media fila.
  assert.deepEqual(reunirPiezaDeArriba([importe(108), [...fechas(114), ...desc(114)]], 1, jueces),
    { ok: false, motivo: "a-mas-de-media-celda" });
  assert.equal(reunirPiezaDeArriba([importe(108.1), [...fechas(114), ...desc(114)]], 1, jueces).ok, true,
    "a menos de media celda, sí");
});

test("REGLA-6 · dos piezas en la MISMA columna no son dos mitades: `columna-compartida`", () => {
  // la pieza trae otro pedazo de descripción en la columna que el renglón ya ocupa
  const pieza = [W(270, 110.6, 300, "OTRA"), ...importe(110.6)];
  assert.deepEqual(reunirPiezaDeArriba([pieza, [...fechas(114), ...desc(114)]], 1, jueces),
    { ok: false, motivo: "columna-compartida" });
});

test("REGLA-7 · una pieza con DOS dueños posibles no es de nadie: `pieza-disputada`", () => {
  // Las dos bandas que abren (arriba y abajo) quedan a menos de media celda de la pieza. Nunca se elige.
  const filas = [[...fechas(108.5), ...desc(108.5)], importe(111.4), [...fechas(114), ...desc(114)]];
  assert.deepEqual(reunirPiezaDeArriba(filas, 2, jueces), { ok: false, motivo: "pieza-disputada" });
});

test("REGLA-8 · sin rayas, fuera de la rejilla o sin celda que la encierre: no hay evidencia", () => {
  const filas = [importe(110.6), [...fechas(114), ...desc(114)]];
  assert.deepEqual(reunirPiezaDeArriba(filas, 1, { ...jueces, rayas: undefined }), { ok: false, motivo: "sin-rejilla" });
  assert.deepEqual(reunirPiezaDeArriba(filas, 1, { ...jueces, rayas: [] }), { ok: false, motivo: "sin-rejilla" });
  const afuera = [[W(590, 110.6, 596, "$"), W(598, 110.6, 640, "1,300.00")], [...fechas(114), ...desc(114)]];
  assert.deepEqual(reunirPiezaDeArriba(afuera, 1, jueces), { ok: false, motivo: "fuera-de-la-rejilla" });
  const sinHorizontales = RAYAS.filter((r) => r.orientacion === "vertical")
    .concat([{ orientacion: "horizontal", x: 40, x2: 580, y: 99.7, y2: 100.3 }, { orientacion: "horizontal", x: 40, x2: 580, y: 147.7, y2: 148.3 },
      { orientacion: "horizontal", x: 40, x2: 580, y: 135.7, y2: 136.3 }]);
  assert.equal(mitadesDeUnRenglon(fechas(114), importe(110.6), sinHorizontales), null,
    "control: con una celda (alta) que encierre el renglón, la geometría habla");
  assert.equal(mitadesDeUnRenglon(fechas(99), importe(98), RAYAS), "fuera-de-la-rejilla",
    "el tope por encima de la tabla no es de la tabla");
});

test("REGLA-9 · `mitadesDeUnRenglon` no lee el texto: sólo cajas", () => {
  const sinTexto = (b) => b.map(({ x, y, x2 }) => ({ x, y, x2 }));
  assert.equal(mitadesDeUnRenglon(sinTexto(fechas(114)), sinTexto(importe(110.6)), RAYAS), null);
});

// ─── la reparación hermana (la raya pegada) y la reunión no se pisan ─────────────────────────

test("RAYA · una fila que la reparación de la raya ya captura NO cuenta como partida", () => {
  // El importe trae la raya derecha de la tabla pegada (`/`) y la vertical está debajo: el perfil
  // la lee con su propia reparación. Si la reunión no usara ESE juez, la contaría «sin reunir».
  const pg = { numero: 1, rayas: RAYAS, palabras: [...completa(102), ...fechas(114), ...desc(114), W(530, 114, 580.5, "1,300.00/")] };
  const r = extraerMovimientos([pg], { periodo: "2026-07", perfil });
  assert.equal(r.meta.cierres_sobre_raya, 1, "la raya la reparó");
  assert.equal(r.meta.filas_partidas_sin_reunir, 0, "y no se contó como fila partida");
  assert.equal(r.meta.filas_reunidas, 0);
});

test("RAYA · una pieza cuyo importe trae la raya pegada se reúne, y DESPUÉS la raya se repara", () => {
  const pg = { numero: 1, rayas: RAYAS, palabras: [...completa(102), W(520, 110.6, 526, "$"), W(530, 110.6, 580.5, "1,300.00/"), ...fechas(114), ...desc(114)] };
  const r = extraerMovimientos([pg], { periodo: "2026-07", perfil });
  assert.equal(r.meta.filas_reunidas, 1);
  assert.equal(r.meta.cierres_sobre_raya, 1, "el orden del extractor: reunión primero, raya después");
  assert.equal(r.filas.length, 2);
});

// ─── no-regresión: ninguna lectura de hoy cambia ─────────────────────────────────────────────

test("NO-REGRESIÓN · TODAS las demás fixtures de crédito leen IDÉNTICO con y sin la reunión", () => {
  const nombres = readdirSync(FIX).filter((n) => /^estado-santander-credito-.*\.xhtml$/.test(n)
    && !/fila-partida|dos-renglones/.test(n));
  assert.ok(nombres.length >= 15, `el barrido encontró las fixtures (${nombres.length})`);
  for (const n of nombres) {
    const fuente = leer(n);
    for (const pgs of [conRayas(fuente), parsePaginas(fuente)]) {
      const a = extraerMovimientos(pgs, { periodo: "2026-07", perfil: ANTES });
      const b = extraerMovimientos(pgs, { periodo: "2026-07", perfil });
      assert.equal(b.ok, a.ok, `${n}: mismo ok`);
      assert.deepEqual(sinMeta(b.filas || []), sinMeta(a.filas || []), `${n}: mismas filas`);
      assert.deepEqual(b.omitidas, a.omitidas, `${n}: mismas omitidas`);
      assert.equal(b.meta.filas_reunidas, 0, `${n}: no reúne nada`);
    }
  }
});

test("NO-REGRESIÓN · los demás perfiles no heredan la regla (débito conserva la suya)", () => {
  assert.equal(PERFILES.bbva.reunirPartidas, undefined);
  assert.equal(PERFILES.hsbc.reunirPartidas, undefined);
  assert.notEqual(PERFILES["santander-débito"].reunirPartidas, perfil.reunirPartidas);
});

// ─── el instrumento lee como el extractor ────────────────────────────────────────────────────

test("SONDEO · reúne con el MISMO hook, y su cruce de candidatas sigue cerrando", () => {
  const c = sondearEstado(conRayas(PARTIDA), { perfil });
  assert.equal(c.ok, true);
  assert.equal(c.filas_reunidas, 2);
  assert.equal(c.cruce.coincide, true, "el sondeo cuenta las mismas candidatas que el extractor");
  assert.equal(c.cuadre.ok, true, "y rinde el mismo veredicto: CUADRA");
});

// ─── por sintaxis: lo que es del ARCHIVO, no de una corrida ─────────────────────────────────

test("SINTAXIS · la regla no negocia ninguna tolerancia, mira sólo ARRIBA, y el extractor le pasa la página", () => {
  const leer = (m) => readFileSync(new URL(`./pdf-estado/${m}.mjs`, import.meta.url), "utf8");
  const src = leer("reparaciones"), motor = leer("motor"), credito = leer("santander-credito");
  const fn = src.slice(src.indexOf("export function mitadesDeUnRenglon"), src.indexOf("// ─── SPEC-F2§B11-RAYA"));
  assert.ok(fn.length > 1000, "el corte encontró las dos funciones");
  const codigo = fn.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/tolerancia|TOL_|dpi|psm|verificarContraTotales/.test(codigo), "no toca ni una tolerancia ni el juez");
  assert.match(codigo, /filas\[i - 1\]/, "la pieza es la banda de ARRIBA");
  assert.ok(!/filas\[i \+ 1\]/.test(codigo), "y la de abajo no se mira");
  assert.match(codigo, /if \(seLee\(ancla\)\) return null;/, "el guard de no-regresión");
  // La página viaja al hook: sus rayas son la evidencia.
  assert.match(motor, /reunirPartidas\(filas, idx, ctx, pg\)/, "el extractor le pasa la página");
  // El juez de «ya se lee» del perfil incluye su reparación de la raya.
  const hook = credito.slice(credito.indexOf("reunirPartidas(filas, i, _ctx, pagina)"), credito.indexOf("reunirPartidas(filas, i, _ctx, pagina)") + 600);
  assert.match(hook, /this\.repararCierre\(fila, pagina\)/, "«ya se lee» es CON la reparación de la raya");
});

test("SINTAXIS · el CLI tiene una glosa para CADA motivo que la regla puede emitir", () => {
  const src = readFileSync(new URL("./pdf-estado/reparaciones.mjs", import.meta.url), "utf8");
  const fn = src.slice(src.indexOf("export function mitadesDeUnRenglon"), src.indexOf("// ─── SPEC-F2§B11-RAYA"));
  const motivos = new Set([...fn.matchAll(/"([a-z]+(?:-[a-z]+)+)"/g)].map((m) => m[1]));
  for (const m of ["sin-rejilla", "fuera-de-la-rejilla", "sin-celda", "a-mas-de-media-celda", "columna-compartida", "no-se-completo", "pieza-disputada"]) {
    assert.ok(motivos.has(m), `la regla emite ${m}`);
  }
  const cli = fuenteDeLaParte("anuncios");
  const tabla = cli.slice(cli.indexOf("const GLOSAS_DE_FILA_PARTIDA"), cli.indexOf("};", cli.indexOf("const GLOSAS_DE_FILA_PARTIDA")));
  for (const m of motivos) assert.ok(tabla.includes(`"${m}"`), `glosa para ${m}: un kebab sin glosa enseña a ignorar la línea`);
});
