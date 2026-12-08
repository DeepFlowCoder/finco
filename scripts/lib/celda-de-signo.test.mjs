// celda-de-signo.test — SPEC-F2§B11-SIGNO (recibo 0239): el signo que el banco imprime en la CELDA DE
// SIGNO de cada renglón del detalle de `santander-crédito`, leído de la capa estructural del archivo
// (un SELLO de 1 bit, no un token de OCR) y usado en la composición con una precedencia declarada:
// el ANCLA se corrobora (contradecirla NIEGA, nombrado), el DEFAULT cede al signo, y sin signo legible
// todo es como siempre. El JUEZ no cambia: cuadre exacto por los dos lados.
//
// Material 100% SINTÉTICO: bitmaps dibujados acá y en `fixture-a-pdf.mjs`, y la fixture
// `estado-santander-credito-signo.xhtml` (cifras y comercios inventados). Ni un documento real.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { deflateSync } from "node:zlib";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  formaDeSello, decodificarSello, FORMAS_DE_SIGNO, SIN_FORMA_DE_SIGNO,
} from "./glifo-de-signo.mjs";
import { geometriaDeContenido, rayasDelPdf } from "./pdf-rayas.mjs";
import { signoDeFila, SIN_SIGNO } from "./celda-de-signo.mjs";
import { componer, CLASE_POR_SIGNO, SIGNO_CONTRADICE_ANCLA, subChequeoComposicion, ladosDelSubChequeo } from "./movimientos-composicion.mjs";
import { PERFILES, agruparFilas, extraerMovimientos, extraerTotales, verificarContraTotales } from "./pdf-estado.mjs";
import { extraerPaginas } from "./extraer-paginas.mjs";
import { reforzarLecturaPorCuadre } from "./reforzar-lectura.mjs";
import { sondearEstado, lineasDeSondeo } from "./sondeo-credito.mjs";
import { parseFixture, pdfDeTexto, bitsDeSello } from "../../tests/herramientas/fixture-a-pdf.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const FIX = join(AQUI, "..", "..", "tests", "fixtures", "pdf-estado");
const SIGNO = "estado-santander-credito-signo.xhtml";
const perfil = PERFILES["santander-crédito"];

// ── utilidades ─────────────────────────────────────────────────────────────────────────────────
/** Un sello a partir de un dibujo en texto (`#` = tinta). */
function sello(dibujo, { escalaX = 1, escalaY = 1 } = {}) {
  const filas = dibujo.trim().split("\n").map((l) => l.trim());
  const alto = filas.length, ancho = filas[0].length;
  return formaDeSello({ ancho, alto, pinta: (c, r) => filas[r][c] === "#", escalaX, escalaY });
}

/** Una fixture → PDF con capa de texto (rayas en un `Do`, sellos en la página) → páginas leídas. */
function leerFixture(xhtml) {
  const tmp = mkdtempSync(join(tmpdir(), "signo-celda-"));
  try {
    const pdf = join(tmp, "x.pdf");
    writeFileSync(pdf, pdfDeTexto(parseFixture(xhtml), { rayasEnForma: true }));
    return extraerPaginas(pdf, { rayas: true });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
const fixture = () => readFileSync(join(FIX, SIGNO), "utf8");
/** La fixture con el sello del renglón que abre en `top` cambiado a `forma` (o quitado con null). */
function conSello(xhtml, top, forma) {
  return xhtml.replace(/\n\s*<sello [^>]*\/>/g, (m) => {
    const y = Number(/yMin="([\d.]+)"/.exec(m)[1]);
    if (y < top || y > top + 9) return m;
    if (forma == null) return "";
    // La caja de cada forma, la misma que usa la fixture: un `+` en la caja de un `-` quedaría aplastado.
    const [y0, y1] = forma === "-" ? [top + 3.6, top + 5.85] : [top + 2.4, top + 6.9];
    return `\n    <sello xMin="516.500000" yMin="${y0.toFixed(6)}" xMax="521.000000" yMax="${y1.toFixed(6)}" forma="${forma}"/>`;
  });
}
const extraer = (p, pf = perfil) => extraerMovimientos(p, { periodo: "2026-01", perfil: pf });
const { leerSigno: _l, ...perfilSinSigno } = perfil;

function veredicto(p, pf = perfil) {
  const r = extraer(p, pf);
  if (!r.ok) return { ok: false, errores: r.errores };
  const t = extraerTotales(p, pf);
  const v = verificarContraTotales(r.filas, t, 0);
  const sub = subChequeoComposicion(r.filas, t);
  return { ok: true, cuadra: v.ok, direccion: v.direccion, sub, lados: ladosDelSubChequeo(sub).ok, r };
}

/** La ref (`p2:7`) del renglón que contiene `palabra`. */
function refDe(paginas, palabra) {
  for (const pg of paginas) {
    const i = agruparFilas(pg.palabras).findIndex((f) => f.some((w) => w.texto === palabra));
    if (i >= 0) return `p${pg.numero}:${i + 1}`;
  }
  return null;
}

// ── A · la FORMA de la tinta ───────────────────────────────────────────────────────────────────
const CRUZ = `
...................
.......##..........
.......##..........
.......##..........
.......##..........
.###############...
.###############...
.......##..........
.......##..........
.......##..........
.......##..........
...................`;
const BARRA = `
..............
...##########.
...##########.
...##########.
..............`;

test("SIGNO · forma: una CRUZ con margen es `+`, una BARRA sólida es `-`, y la caja es la de la TINTA", () => {
  const c = sello(CRUZ);
  assert.equal(c.forma, FORMAS_DE_SIGNO.MAS);
  assert.deepEqual(c.tinta, { c0: 1, r0: 1, c1: 15, r1: 10 });
  const b = sello(BARRA);
  assert.equal(b.forma, FORMAS_DE_SIGNO.MENOS);
  assert.deepEqual(b.tinta, { c0: 3, r0: 1, c1: 12, r1: 3 });
});

test("SIGNO · forma: el TAMAÑO del sello no decide — los sellos del arnés (otros tamaños) dan la misma forma", () => {
  for (const [forma, esperada] of [["+", "+"], ["-", "-"], ["x", null]]) {
    const { w, h, datos } = bitsDeSello(forma);
    const dec = decodificarSello({ ancho: w, alto: h, datos });
    assert.equal(dec.ok, true);
    assert.equal(formaDeSello({ ancho: w, alto: h, pinta: dec.pinta }).forma, esperada, forma);
  }
});

test("SIGNO · forma: lo que NO es un signo sale `null` con su motivo (fail-closed hacia «no decide»)", () => {
  const casos = {
    vacio: ["....\n....\n....", SIN_FORMA_DE_SIGNO.SIN_TINTA],
    bloque: ["####\n####\n####\n####", SIN_FORMA_DE_SIGNO.NO_RECONOCIDA],
    palo: ["##\n##\n##\n##\n##\n##", SIN_FORMA_DE_SIGNO.NO_RECONOCIDA],
    te: ["#######\n...#...\n...#...\n...#...\n...#...\n...#...\n...#...", SIN_FORMA_DE_SIGNO.NO_RECONOCIDA],
    ele: ["#......\n#......\n#......\n#......\n#......\n#......\n#######", SIN_FORMA_DE_SIGNO.NO_RECONOCIDA],
    equis: ["#.....#\n.#...#.\n..#.#..\n...#...\n..#.#..\n.#...#.\n#.....#", SIN_FORMA_DE_SIGNO.NO_RECONOCIDA],
    cruzConMancha: ["#..#...\n...#...\n...#...\n#######\n...#...\n...#...\n...#...", SIN_FORMA_DE_SIGNO.NO_RECONOCIDA],
    barraConHueco: ["##...#####\n##########", SIN_FORMA_DE_SIGNO.NO_RECONOCIDA],
  };
  for (const [nombre, [dibujo, motivo]] of Object.entries(casos)) {
    const f = sello(dibujo);
    assert.equal(f.forma, null, nombre);
    assert.equal(f.motivo, motivo, nombre);
  }
});

test("SIGNO · forma: la razón de aspecto se mide en PUNTOS — una cruz aplastada en el papel ya no es `+`", () => {
  assert.equal(sello(CRUZ).forma, "+");
  assert.equal(sello(CRUZ, { escalaY: 0.4 }).forma, null);
  // Y una barra que en el papel queda más alta que ancha tampoco es `-`.
  assert.equal(sello(BARRA, { escalaY: 6 }).forma, null);
});

test("SIGNO · decodificar: un bit en CERO pinta (el `/Decode` por default); `[1 0]` invierte; datos cortos se nombran", () => {
  const datos = Buffer.from([0b01111111]); // 1×8: sólo el primer píxel en cero
  const dec = decodificarSello({ ancho: 8, alto: 1, datos });
  assert.equal(dec.pinta(0, 0), true);
  assert.equal(dec.pinta(1, 0), false);
  const inv = decodificarSello({ ancho: 8, alto: 1, datos, invertida: true });
  assert.equal(inv.pinta(0, 0), false);
  assert.equal(inv.pinta(1, 0), true);
  assert.equal(decodificarSello({ ancho: 16, alto: 2, datos }).motivo, SIN_FORMA_DE_SIGNO.DATOS_CORTOS);
});

// ── B · el RECORRIDO encuentra el sello donde el programa lo pone ──────────────────────────────
const selloInline = (forma, { claves = "/W {w} /H {h} /IM true /BPC 1", datos } = {}) => {
  const b = bitsDeSello(forma);
  const d = datos ?? b.datos;
  return Buffer.concat([
    Buffer.from(` BI ${claves.replace("{w}", b.w).replace("{h}", b.h)} ID `, "latin1"), d, Buffer.from("\nEI ", "latin1"),
  ]);
};

test("SIGNO · recorrido: un `BI … ID … EI` bajo su `cm` sale con la caja de su TINTA y su forma", () => {
  const prog = Buffer.concat([Buffer.from("q 4.5 0 0 4.5 100 200 cm", "latin1"), selloInline("+"), Buffer.from("Q", "latin1")]);
  const g = geometriaDeContenido(prog, { sellos: true });
  assert.equal(g.sellos.length, 1);
  const s = g.sellos[0];
  assert.equal(s.forma, "+");
  // El sello del arnés es 16×16 y su tinta va de la columna 1 a la 14 y de la fila 1 a la 14.
  const px = 4.5 / 16;
  assert.ok(Math.abs(s.x0 - (100 + px)) < 1e-9 && Math.abs(s.x1 - (100 + 15 * px)) < 1e-9);
  assert.ok(Math.abs(s.y0 - (200 + px)) < 1e-9 && Math.abs(s.y1 - (200 + 15 * px)) < 1e-9);
});

test("SIGNO · recorrido: SIN la opción el recorrido es el de siempre — mismas rayas, ninguna clave nueva", () => {
  const prog = Buffer.concat([
    Buffer.from("0.5 w 50 500 m 550 500 l S q 4.5 0 0 4.5 100 200 cm", "latin1"), selloInline("-"),
    Buffer.from("Q 0.5 w 50 400 m 50 500 l S", "latin1"),
  ]);
  const sin = geometriaDeContenido(prog);
  const con = geometriaDeContenido(prog, { sellos: true });
  assert.equal("sellos" in sin, false);
  const { sellos, ...resto } = con;
  assert.deepEqual(resto, sin);
  assert.equal(sellos.length, 1);
});

test("SIGNO · recorrido: claves ENTERAS, `/D [1 0]`, una imagen que no es máscara y un filtro que no se entiende", () => {
  const b = bitsDeSello("+");
  // Claves enteras y el decode invertido (con los bits invertidos dibuja la MISMA cruz).
  const invertidos = Buffer.from(b.datos.map((x) => x ^ 0xff));
  const conInv = geometriaDeContenido(Buffer.concat([Buffer.from("q 4 0 0 4 0 0 cm", "latin1"),
    selloInline("+", { claves: "/Width {w} /Height {h} /ImageMask true /D [1 0]", datos: invertidos }), Buffer.from("Q", "latin1")]), { sellos: true });
  assert.equal(conInv.sellos[0].forma, "+");
  // Una imagen de grises NO es un sello: no pinta «con la tinta vigente».
  const gris = geometriaDeContenido(Buffer.concat([Buffer.from("q 4 0 0 4 0 0 cm", "latin1"),
    selloInline("+", { claves: "/W {w} /H {h} /CS /G /BPC 1" }), Buffer.from("Q", "latin1")]), { sellos: true });
  assert.deepEqual([gris.sellos[0].forma, gris.sellos[0].motivo], [null, SIN_FORMA_DE_SIGNO.NO_ES_SELLO]);
  // `/AHx` no se entiende: se NOMBRA, jamás se lee basura como glifo.
  const ahx = geometriaDeContenido(Buffer.concat([Buffer.from("q 4 0 0 4 0 0 cm", "latin1"),
    selloInline("+", { claves: "/W {w} /H {h} /IM true /F /AHx" }), Buffer.from("Q", "latin1")]), { sellos: true });
  assert.deepEqual([ahx.sellos[0].forma, ahx.sellos[0].motivo], [null, SIN_FORMA_DE_SIGNO.FILTRO]);
  // `/Fl` sí: los bits deflados dibujan la misma cruz.
  const fl = geometriaDeContenido(Buffer.concat([Buffer.from("q 4 0 0 4 0 0 cm", "latin1"),
    selloInline("+", { claves: "/W {w} /H {h} /IM true /F /Fl", datos: deflateSync(b.datos) }), Buffer.from("Q", "latin1")]), { sellos: true });
  assert.equal(fl.sellos[0].forma, "+");
});

test("SIGNO · `rayasDelPdf({glifos})`: los sellos llegan en el marco de las PALABRAS (origen arriba) y con su censo", () => {
  const contenido = Buffer.concat([Buffer.from("q 4.5 0 0 4.5 500 700 cm", "latin1"), selloInline("-"), Buffer.from("Q", "latin1")]);
  const pdf = Buffer.concat([
    Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n", "latin1"),
    Buffer.from("3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >> endobj\n", "latin1"),
    Buffer.from(`4 0 obj << /Length ${contenido.length} >>\nstream\n`, "latin1"), contenido,
    Buffer.from("\nendstream endobj\ntrailer << /Root 1 0 R /Size 5 >>\n%%EOF\n", "latin1"),
  ]);
  const sin = rayasDelPdf(pdf);
  assert.equal("glifos" in sin.paginas[0], false, "sin la opción, la salida es la de siempre");
  const inf = rayasDelPdf(pdf, { glifos: true });
  const g = inf.paginas[0].glifos;
  assert.equal(g.length, 1);
  assert.equal(g[0].forma, "-");
  // La barra del arnés ocupa las filas 1-3 de 8: en el papel, de 792−(700+4.5·7/8) hacia abajo.
  assert.ok(Math.abs(g[0].y - (792 - (700 + 4.5 * 7 / 8))) < 1e-9, `y=${g[0].y}`);
  assert.deepEqual(inf.glifos_por_forma, { "+": 0, "-": 1, sin_forma: 0 });
});

// ── C · la CELDA: qué sello es de qué renglón ──────────────────────────────────────────────────
// Una tabla de seis verticales (la firma del detalle) y renglones de 10 pt desde y=100.
const COLS = [40, 90, 140, 490, 504, 580];
function pagina({ sellos = [], conRayas = true, ys = [100, 110, 120, 130, 140], cols = COLS } = {}) {
  const rayas = [];
  if (conRayas) {
    for (const y of ys) rayas.push({ x: cols[0], y: y - 0.3, x2: cols[cols.length - 1], y2: y + 0.3, orientacion: "horizontal" });
    for (const x of cols) rayas.push({ x: x - 0.3, y: ys[0], x2: x + 0.3, y2: ys[ys.length - 1], orientacion: "vertical" });
  }
  return { numero: 1, rayas, glifos: sellos };
}
const enCelda = (forma, top, cx = 497) => ({ x: cx - 1.8, y: top + 3.2, x2: cx + 1.8, y2: top + 6.8, forma, motivo: null });
const filaEn = (top, dx = 0) => [{ x: 44, x2: 80, y: top + dx, texto: "f" }, { x: 150, x2: 200, y: top, texto: "d" }, { x: 540, x2: 575, y: top, texto: "i" }];
const CFG = { celda: 2 };

test("SIGNO · celda: cada renglón toma el sello de SU celda de signo", () => {
  const pg = pagina({ sellos: [enCelda("+", 100), enCelda("-", 110), enCelda("+", 120)] });
  assert.deepEqual(signoDeFila(filaEn(101.5), pg, CFG), { signo: "+", motivo: null });
  assert.deepEqual(signoDeFila(filaEn(111.5), pg, CFG), { signo: "-", motivo: null });
  assert.deepEqual(signoDeFila(filaEn(121.5), pg, CFG), { signo: "+", motivo: null });
});

test("SIGNO · celda: el tope del OCR que asoma unas décimas SOBRE la raya de su celda NO se lleva el signo del vecino de arriba (MEDIDO en tesseract 450)", () => {
  const pg = pagina({ sellos: [enCelda("+", 100), enCelda("-", 110)] });
  // El tope del renglón del abono quedó 0.3 pt arriba de su raya (110): con «la celda que contiene el
  // tope» se leía el `+` del renglón de arriba — un abono con ancla CONTRA el signo de su vecino.
  assert.deepEqual(signoDeFila(filaEn(109.7), pg, CFG), { signo: "-", motivo: null });
});

test("SIGNO · celda: una celda VACÍA no presta el sello del renglón de abajo", () => {
  const pg = pagina({ sellos: [enCelda("+", 100), enCelda("-", 120)] });
  assert.deepEqual(signoDeFila(filaEn(111.5), pg, CFG), { signo: null, motivo: "celda-sin-sello" });
});

test("SIGNO · celda: todas las negativas son NOMBRADAS y ninguna decide nada", () => {
  const casos = [
    [filaEn(101.5), { ...pagina({ sellos: [enCelda("+", 100)] }), glifos: undefined }, "sin-lectura-de-sellos"],
    [filaEn(101.5), pagina({ sellos: [enCelda("+", 100)], conRayas: false }), "sin-rejilla"],
    [[{ x: 10, x2: 30, y: 101.5 }], pagina({ sellos: [enCelda("+", 100)] }), "fila-fuera-de-la-tabla"],
    [filaEn(101.5), pagina({ sellos: [enCelda("+", 100)], cols: [40, 504, 580] }), "tabla-sin-celda-de-signo"],
    [filaEn(101.5), pagina({ sellos: [enCelda("+", 100), { ...enCelda("+", 100), x: 492, x2: 495 }] }), "celda-con-varios-sellos"],
    [filaEn(101.5), pagina({ sellos: [{ ...enCelda(null, 100), motivo: "forma-no-reconocida" }] }), "sello-sin-forma-de-signo"],
    [filaEn(105), pagina({ sellos: [enCelda("+", 100), enCelda("-", 110)] }), "fila-en-dos-renglones"],
    [filaEn(101.5, 6), pagina({ sellos: [enCelda("+", 100), enCelda("-", 110)] }), "fila-en-dos-renglones"],
    [filaEn(139.9), pagina({ sellos: [enCelda("+", 100)] }), "sin-celda"],
  ];
  for (const [fila, pg, motivo] of casos) {
    assert.deepEqual(signoDeFila(fila, pg, CFG), { signo: null, motivo }, motivo);
    assert.ok(motivo in SIN_SIGNO, `${motivo} tiene glosa`);
  }
});

test("SIGNO · celda: un `+` impreso en OTRA columna (la descripción, el resumen) no es el signo del renglón", () => {
  const pg = pagina({ sellos: [enCelda("-", 100), enCelda("+", 100, 300)] });
  assert.deepEqual(signoDeFila(filaEn(101.5), pg, CFG), { signo: "-", motivo: null });
});

// ── D · la COMPOSICIÓN: precedencia declarada ──────────────────────────────────────────────────
const REGLAS = perfil.composicionMovimientos;
const FIRMAS = perfil.signoEnCelda.firmas;
const cruda = (ref, ancla, signo, centavos = 100) => ({ ref, ancla, signo, centavos });

test("SIGNO · componer: el DEFAULT cede al signo; el ANCLA que coincide sigue igual; sin signo, como siempre", () => {
  const c = componer([
    cruda("p1:1", "tienda", "-"), cruda("p1:2", "pago por transferencia", "-"),
    cruda("p1:3", "tienda", "+"), cruda("p1:4", "tienda", null), cruda("p1:5", "pago por transferencia", null),
  ], REGLAS, { firmasDeSigno: FIRMAS });
  assert.equal(c.verificable, true);
  const por = Object.fromEntries(c.incluidas.map((x) => [x.ref, [x.clase, Math.sign(x.monto_centavos), !!x.por_signo, x.por_ancla]]));
  assert.deepEqual(por, {
    "p1:1": [CLASE_POR_SIGNO[1], 1, true, false],
    "p1:2": ["pago/credito", 1, false, true],
    "p1:3": ["transaccion-comun", -1, false, false],
    "p1:4": ["transaccion-comun", -1, false, false],
    "p1:5": ["pago/credito", 1, false, true],
  });
  assert.deepEqual(c.porClase[CLASE_POR_SIGNO[1]], { n: 1, accion: "incluir", firma: 1 });
});

test("SIGNO · componer: un signo que CONTRADICE al ancla NIEGA la composición entera, nombrando las filas", () => {
  const c = componer([cruda("p1:1", "pago por transferencia", "+"), cruda("p1:2", "tienda", "-"),
    cruda("p1:3", "su pago recibido", "+")], REGLAS, { firmasDeSigno: FIRMAS });
  assert.equal(c.verificable, false);
  assert.equal(c.motivo, SIGNO_CONTRADICE_ANCLA);
  assert.deepEqual(c.conflictos, ["p1:1", "p1:3"]);
  assert.deepEqual(c.incluidas, []);
});

test("SIGNO · componer: SIN `firmasDeSigno` el signo de la fila no se mira — idéntico a antes", () => {
  const filas = [cruda("p1:1", "tienda", "-"), cruda("p1:2", "pago por transferencia", "+")];
  const sinSigno = filas.map(({ signo, ...r }) => r);
  const a = componer(filas, REGLAS);
  const b = componer(sinSigno, REGLAS);
  assert.deepEqual(a.porClase, b.porClase);
  assert.deepEqual(a.incluidas.map((x) => [x.clase, x.monto_centavos]), b.incluidas.map((x) => [x.clase, x.monto_centavos]));
});

test("SIGNO · componer: una fila EXCLUIDA no se toca — el signo dice la dirección de un movimiento, no si lo es", () => {
  const reglas = [{ clase: "otra", ancla: /ajuste/, accion: "excluir" }, ...REGLAS];
  const c = componer([cruda("p1:1", "ajuste", "-")], reglas, { firmasDeSigno: FIRMAS });
  assert.equal(c.verificable, true);
  assert.deepEqual(c.excluidas.map((x) => x.clase), ["otra"]);
});

// ── E · la cadena: fixture → PDF (sellos de verdad) → páginas → extracción → cuadre ────────────
test("SIGNO · fixture: con el sello leído el mes CUADRA por los dos lados; el abono sin ancla entra como `abono-por-signo`", () => {
  const p = leerFixture(fixture());
  const v = veredicto(p);
  assert.equal(v.ok, true);
  assert.deepEqual([v.cuadra, v.lados], [true, true]);
  assert.deepEqual(v.r.meta.signos["+"], 3);
  assert.deepEqual(v.r.meta.signos["-"], 2);
  assert.deepEqual(v.r.meta.signos.decidieron, [refDe(p, "DEVOLUCION")]);
  assert.equal(v.r.meta.composicion.porClase["abono-por-signo"].n, 1);
});

test("SIGNO · fixture ANTES: el MISMO documento sin el lector (perfil sin el hook) descuadra con la firma de una dirección mal leída", () => {
  const p = leerFixture(fixture());
  const v = veredicto(p, perfilSinSigno);
  assert.equal(v.ok, true);
  assert.equal(v.cuadra, false);
  assert.deepEqual(v.sub, { cargosDetalle_vs_nuevosCargos: "sobra", pagosDetalle_vs_pagosResumen: "falta" });
});

test("SIGNO · fixture: SIN sellos (o SIN rayas) todo es como siempre — nombrado, sin decidir nada", () => {
  for (const [xhtml, motivo] of [
    [fixture().replace(/\n\s*<sello [^>]*\/>/g, ""), "celda-sin-sello"],
    [fixture().replace(/\n\s*<rule [^>]*\/>/g, ""), "sin-rejilla"],
  ]) {
    const p = leerFixture(xhtml);
    const v = veredicto(p);
    assert.equal(v.cuadra, false, motivo);
    assert.deepEqual(v.sub, { cargosDetalle_vs_nuevosCargos: "sobra", pagosDetalle_vs_pagosResumen: "falta" }, motivo);
    assert.deepEqual(v.r.meta.signos.sin_signo, { [motivo]: 5 }, motivo);
    assert.deepEqual(v.r.meta.signos.decidieron, []);
    const antes = veredicto(p, perfilSinSigno);
    assert.deepEqual(v.r.filas.map((f) => [f.ref, f.monto_centavos]), antes.r.filas.map((f) => [f.ref, f.monto_centavos]), motivo);
  }
});

test("SIGNO · fixture: un sello ILEGIBLE (ni `+` ni `-`) cae al comportamiento de hoy", () => {
  const p = leerFixture(conSello(fixture(), 186, "x"));
  const v = veredicto(p);
  assert.equal(v.cuadra, false);
  assert.deepEqual(v.r.meta.signos.sin_signo, { "sello-sin-forma-de-signo": 1 });
  assert.equal(v.r.filas.find((f) => /DEVOLUCION/.test(f.descripcion)).clase, "transaccion-comun");
});

test("SIGNO · fixture: un sello que CONTRADICE al ancla RECHAZA nombrado (ni el ancla ni el sello mandan en silencio)", () => {
  const p = leerFixture(conSello(fixture(), 114, "+"));
  const r = extraer(p);
  assert.equal(r.ok, false);
  assert.deepEqual(r.errores, [{ fila: refDe(p, "TRANSFERENCIA"), motivo: "signo-contradice-ancla" }]);
});

test("SIGNO · fixture: el REFUERZO adopta la lectura que cuadra con el signo, con la MISMA compuerta (exacto, dos lados)", () => {
  const buena = leerFixture(fixture());
  // La «primera lectura»: la misma sin sellos (el comportamiento de hoy) — descuadra y dispara.
  const primera = leerFixture(fixture().replace(/\n\s*<sello [^>]*\/>/g, ""));
  const sel = reforzarLecturaPorCuadre({ paginas: primera, refuerzo: buena, perfil, periodo: "2026-01" });
  assert.equal(sel.aplicado, true);
  assert.equal(sel.disparo, "descuadre");
});

test("SIGNO · identidad: sobre TODO el material sintético de `santander-crédito` sin sellos, el lector no cambia ni una fila", () => {
  const nombres = readdirSync(FIX).filter((n) => /^estado-santander-credito-.*\.xhtml$/.test(n) && n !== SIGNO);
  assert.ok(nombres.length >= 15, `material suficiente (${nombres.length})`);
  for (const n of nombres) {
    const p = leerFixture(readFileSync(join(FIX, n), "utf8"));
    const a = extraer(p);
    const b = extraer(p, perfilSinSigno);
    const { signos, ...metaA } = a.meta;
    assert.deepEqual({ ...a, meta: metaA }, b, n);
    assert.equal(signos["+"] + signos["-"], 0, `${n}: ningún sello que leer`);
  }
});

test("SIGNO · el SONDEO dice lo que el extractor hizo con el signo (mismo extractor, mismo conteo) y su cruce sigue cerrando", () => {
  const c = sondearEstado(leerFixture(fixture()), { perfil });
  assert.deepEqual(c.signos, { mas: 3, menos: 2, sin_signo: {}, decidieron: 1, contradicen: 0 });
  assert.equal(c.cruce.coincide, true);
  assert.ok(lineasDeSondeo(c, "2026-01").some((l) => l.includes("SIGNO de la celda: + 3 · − 2 · decidieron 1")));
  assert.equal(c.cuadre.ok, true);
});

test("SIGNO · LISTA CERRADA: sólo `santander-crédito` lee el signo de su celda", () => {
  const con = Object.values(PERFILES).filter((p) => typeof p.leerSigno === "function" || p.signoEnCelda).map((p) => p.id);
  assert.deepEqual(con, ["santander-crédito"]);
  assert.deepEqual(perfil.signoEnCelda, { celda: 2, firmas: { "+": -1, "-": 1 } });
});

// ── G · el CLI lo dice (fixture → PDF → ingesta-pdf --dry-run) ─────────────────────────────────
const CLI = join(AQUI, "..", "ingesta-pdf.mjs");
function dryRun(xhtml) {
  const tmp = mkdtempSync(join(tmpdir(), "signo-celda-cli-"));
  try {
    const pdf = join(tmp, "estado.pdf");
    writeFileSync(pdf, pdfDeTexto(parseFixture(xhtml), { rayasEnForma: true }));
    const r = spawnSync(process.execPath, [CLI, "--file", pdf, "--institucion", "santander/Fiesta Rewards",
      "--periodo", "2026-01", "--db", join(tmp, "ledger.sqlite"), "--dry-run"], { encoding: "utf8" });
    return { salida: `${r.stdout}${r.stderr}`, status: r.status };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

test("SIGNO · CLI --dry-run: anuncia los sellos, los renglones que decidieron y CUADRA", () => {
  const { salida, status } = dryRun(fixture());
  assert.equal(status, 0, salida);
  assert.match(salida, /sellos de 1 bit: \d+ \(con forma de signo: \+ 4 · − 3;/);
  assert.match(salida, /celda del signo: \+ 3 · − 2 renglón\(es\) con el sello legible\./);
  const ref = refDe(leerFixture(fixture()), "DEVOLUCION");
  assert.match(salida, new RegExp(`1 renglón\\(es\\) sin ancla toman la dirección que imprime su sello \\(${ref}\\)`));
  assert.match(salida, /abono-por-signo\s+n=\s*1\s+incluir firma=\+1 \(crédito\)/);
  assert.match(salida, /verificarContraTotales: OK — CUADRA/);
});

test("SIGNO · CLI --dry-run: el desacuerdo con el ancla sale RUIDOSO — exit 1, la fila nombrada y la glosa", () => {
  const { salida, status } = dryRun(conSello(fixture(), 114, "+"));
  assert.equal(status, 1);
  assert.match(salida, /RECHAZADO — 1 error\(es\): \[p\d+:\d+:signo-contradice-ancla\]/);
  assert.match(salida, /⚠ 1 renglón\(es\) con el sello impreso CONTRARIO al ancla/);
});

test("SIGNO · CLI --dry-run: sin sellos en el documento la línea DICE que no hubo signo (no es lo mismo que no haber mirado)", () => {
  const { salida } = dryRun(fixture().replace(/\n\s*<sello [^>]*\/>/g, ""));
  assert.match(salida, /celda del signo: \+ 0 · − 0 renglón\(es\) con el sello legible · 5 sin signo \[celda-sin-sello:5\]/);
  assert.match(salida, /verificarContraTotales: DESCUADRE/);
});
