// relectura-franja.test — SPEC-F2§B11-FRANJA: cuando la producción, el refuerzo de página completa y
// la columna ya fallaron, se RELEE la franja fechas + descripción del detalle con el MISMO motor y dpi
// del refuerzo, recortada por la tabla dibujada, y se RELLENAN SÓLO las celdas que la base dejó vacías,
// ancladas a la altura de su renglón dibujado. Se adopta SÓLO con la compuerta del refuerzo; en el
// carril manual es la BASE (`--base-refuerzo`).
//
// Material 100% SINTÉTICO: `estado-santander-credito-franja-muda.xhtml` es el PAPEL completo (cuadra
// exacto). La forma medida del defecto —Vision 600 a página completa no devuelve nada en las dos
// celdas de FECHA de una franja de renglones, y en alguno tampoco la descripción, aunque sí lee el
// importe (likeu 2026-08)— se fabrica acá quitándole al papel esas palabras; los recortes se simulan
// con las palabras del papel dentro de cada tramo, con el tope corrido. Vision no corre en CI (ubuntu):
// su mitad impura la ejercita `tests/herramientas/falsar-relectura-franja.sh`.
//
// LO QUE ESTE ARCHIVO TIENE QUE PODER PONER ROJO:
//   · que la franja releída deje de completar el detalle (el defecto vuelve);
//   · que una relectura que NO cuadra exacto se adopte, o que borre el rechazo original (la negativa);
//   · que se rellene una celda que la base ya trae (una fecha ilegible, una descripción), o que se
//     toque un renglón que la base ya captura;
//   · que algo agregado quede FUERA de su renglón dibujado, o que un recorte aporte fuera de su tramo;
//   · que lo agregado no se ancle (el renglón se parte) o se ancle sin rigidez (dos líneas en una);
//   · que el tope que ASOMA sobre la raya (medido: hasta 2 pt) cuente para el renglón de arriba;
//   · que el CLI la corra antes de que la columna falle, sobre otra base, o con otra compuerta.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePaginas, PERFILES, agruparFilas, TOL_BANDA } from "./pdf-estado.mjs";
import { rayasDelPdf } from "./pdf-rayas.mjs";
import { estadoDeLectura, reforzarLecturaPorCuadre } from "./reforzar-lectura.mjs";
import {
  franjaDeFechasYDescripcion, rellenarCeldasVacias, extenderConFranja, renglonDelTope, NEGATIVAS_DE_FRANJA,
} from "./relectura-franja.mjs";
import { relecturaFranjaDeArtefacto, refuerzoDetalleOcrDeArtefacto } from "./perfil-de-artefacto.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";
import { fuenteDelComando, fuenteDeLaParte, fuenteDeLaFamilia } from "../../tests/herramientas/fuente-ingesta-pdf.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, "..", "..", "tests", "fixtures", "pdf-estado");
const PAPEL = readFileSync(join(FIX, "estado-santander-credito-franja-muda.xhtml"), "utf8");
const perfil = PERFILES["santander-crédito"];
const PERIODO = "2026-07";
const CFG = { renglones: 20, celdas: 3 };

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
const papel = () => conRayas(PAPEL);
const lectura = (pgs) => estadoDeLectura(pgs, perfil, PERIODO);
const cx = (w) => (w.x + w.x2) / 2;
/** ¿la palabra está en las celdas de FECHA (centro < 180) y su tope en [y0, y1)? */
const enFechas = (w, y0, y1) => cx(w) < 180 && w.y >= y0 && w.y < y1;
/** ¿en la celda de la DESCRIPCIÓN (180 ≤ centro < 490)? */
const enDescripcion = (w, y0, y1) => cx(w) >= 180 && cx(w) < 490 && w.y >= y0 && w.y < y1;

/**
 * LA FORMA MEDIDA DEL DEFECTO: la lectura de página completa (el refuerzo) no devuelve las FECHAS de
 * los renglones 4 a 9 de la titular (topes 138…232, incluido el renglón ALTO) ni de la adicional
 * (tope 322…336), y en el renglón 5 (tope 152) tampoco la descripción. Lee todos los importes.
 */
function refuerzoMudo(cambiar = (pg) => pg) {
  return papel().map((pg) => pg.numero !== 2 ? pg : cambiar({
    ...pg,
    palabras: pg.palabras.filter((w) => !enFechas(w, 138, 232) && !enFechas(w, 322, 336) && !enDescripcion(w, 152, 166)),
  }));
}

/** La producción (tesseract): el papel con UN importe inflado — la firma `sobra`. */
function produccionInflada() {
  return papel().map((pg) => pg.numero !== 2 ? pg : {
    ...pg, palabras: pg.palabras.map((w) => (w.texto === "375.50" ? { ...w, texto: "875.50" } : w)),
  });
}

/**
 * Lo que devolverían los RECORTES de la franja: las palabras del PAPEL dentro de cada tramo, en puntos
 * de página y con el tope corrido (un recorte arma sus líneas por su cuenta). `daño` deja modificar
 * alguna palabra.
 */
function recortesDelPapel(franja, { deriva = 0.5, daño = (w) => w } = {}) {
  const pg = papel().find((p) => p.numero === 2);
  return franja.tramos.map((t) => ({
    ...t,
    palabras: pg.palabras
      .filter((w) => cx(w) >= t.x0 && cx(w) <= t.x1 && w.y >= t.y0 && w.y < t.y1)
      .map((w) => daño({ ...w, y: w.y + deriva })),
  }));
}
const filasDe = (pgs) => lectura(pgs).extraccion.filas;
/** El lector inyectable de `extenderConFranja`, con los recortes simulados. */
const leerDelPapel = (opts) => (tramos) => recortesDelPapel({ tramos }, opts);
const firmaFila = (f) => `${f.fecha}|${f.monto_centavos}|${f.descripcion}`;

// ─── la premisa: el papel cuadra, el refuerzo mudo y la producción inflada no ─────────────────

test("PREMISA · el papel CUADRA; el refuerzo sin la franja de fechas FALTA; la producción inflada SOBRA", () => {
  const p = lectura(papel());
  assert.equal(p.extraccion.filas.length, 13);
  assert.deepEqual([p.verificacion.ok, p.lados.cargos, p.lados.pagos], [true, "cuadra", "cuadra"]);
  const v = lectura(refuerzoMudo());
  assert.equal(v.extraccion.ok, true);
  assert.equal(v.extraccion.filas.length, 6, "los 7 renglones sin fecha no son candidatos: se pierden en silencio");
  assert.equal(v.extraccion.omitidas.filter((o) => o.motivo === "fecha-no-legible").length, 0, "…sin dejar rastro");
  assert.equal(v.verificacion.ok, false);
  assert.equal(v.lados.cargos, "falta");
  const t = lectura(produccionInflada());
  assert.equal(t.lados.cargos, "sobra");
  const sel = reforzarLecturaPorCuadre({ paginas: produccionInflada(), refuerzo: refuerzoMudo(), perfil, periodo: PERIODO });
  assert.equal(sel.aplicado, false);
  assert.equal(sel.motivo, "refuerzo-descuadra");
});

// ─── la cura, por la cadena entera ─────────────────────────────────────────────────────────────

test("CURA · rellenar las celdas vacías de la franja completa el detalle y la compuerta lo ADOPTA: 13 filas, exacto, los dos lados", () => {
  const V = refuerzoMudo();
  const ext = extenderConFranja(V, { ...CFG, filas: filasDe(V) }, leerDelPapel());
  assert.equal(ext.ok, true);
  assert.equal(ext.franja.tablas, 2, "la titular y la adicional");
  assert.equal(ext.renglones, 7, "los 6 renglones mudos de la titular y el de la adicional");
  assert.equal(ext.celdas, 6 * 2 + 1 + 2, "dos fechas por renglón, más la descripción que faltaba en uno");
  const sel = reforzarLecturaPorCuadre({ paginas: produccionInflada(), refuerzo: ext.paginas, perfil, periodo: PERIODO });
  assert.equal(sel.aplicado, true);
  assert.equal(sel.paginas, ext.paginas, "se adopta la lectura extendida, entera");
  assert.equal(sel.estado.extraccion.filas.length, 13);
  assert.deepEqual([sel.estado.verificacion.ok, sel.estado.lados.cargos, sel.estado.lados.pagos], [true, "cuadra", "cuadra"]);
  // …y cada fila es la del papel: fecha, importe y descripción.
  assert.deepEqual(sel.estado.extraccion.filas.map(firmaFila).sort(), lectura(papel()).extraccion.filas.map(firmaFila).sort());
});

test("CURA · es SÓLO RELLENO: cada palabra de la base sigue, idéntica; ninguna fila que la base leía cambia", () => {
  const V = refuerzoMudo();
  const ext = extenderConFranja(V, { ...CFG, filas: filasDe(V) }, leerDelPapel());
  for (const [i, pg] of V.entries()) {
    const k = (w) => `${w.texto}@${w.x},${w.y},${w.x2}`;
    const salida = new Set(ext.paginas[i].palabras.map(k));
    assert.ok(pg.palabras.every((w) => salida.has(k(w))), `página ${pg.numero}: ninguna palabra de la base se quita ni se mueve`);
    assert.equal(ext.paginas[i].palabras.length - pg.palabras.length, pg.numero === 2 ? ext.palabras : 0);
    assert.equal(ext.paginas[i].rayas, pg.rayas, "la capa vectorial viaja con la página");
  }
  const antes = new Set(filasDe(V).map(firmaFila));
  const despues = new Set(filasDe(ext.paginas).map(firmaFila));
  assert.ok([...antes].every((f) => despues.has(f)), "las 6 filas que la base ya leía siguen, idénticas");
});

// ─── LA NEGATIVA: una relectura que no cuadra exacto NO se adopta y el rechazo se conserva ────

test("NEGATIVA · un recorte que lee MAL una fecha (ilegible) no completa el detalle: NO se adopta y queda la PRIMERA", () => {
  const V = refuerzoMudo();
  const T = produccionInflada();
  const ext = extenderConFranja(V, { ...CFG, filas: filasDe(V) },
    leerDelPapel({ daño: (w) => (w.texto === "09-Jul-2026" ? { ...w, texto: "O9-Jul-2026" } : w) }));
  const sel = reforzarLecturaPorCuadre({ paginas: T, refuerzo: ext.paginas, perfil, periodo: PERIODO });
  assert.equal(sel.aplicado, false);
  assert.equal(sel.motivo, "refuerzo-descuadra");
  assert.equal(sel.paginas, T, "se conserva la lectura de producción…");
  assert.equal(lectura(sel.paginas).lados.cargos, "sobra", "…y con ella su rechazo original");
  assert.equal(sel.estado.extraccion.omitidas.filter((o) => o.motivo === "fecha-no-legible").length, 1, "la fila dañada sale ruidosa");
});

test("NEGATIVA · un mes cuya producción YA cuadra no dispara: la franja no puede cambiarlo", () => {
  const V = refuerzoMudo();
  const ext = extenderConFranja(V, { ...CFG, filas: filasDe(V) }, leerDelPapel());
  const sel = reforzarLecturaPorCuadre({ paginas: papel(), refuerzo: ext.paginas, perfil, periodo: PERIODO });
  assert.equal(sel.aplicado, false);
  assert.equal(sel.motivo, "primera-ya-cuadra");
});

// ─── NO SE RELLENA LO QUE NO ESTÁ VACÍO ────────────────────────────────────────────────────────

test("NO RELLENA · una celda con texto conserva el de la BASE: la descripción leída no se cambia por la del recorte", () => {
  const V = refuerzoMudo();
  const ext = extenderConFranja(V, { ...CFG, filas: filasDe(V) },
    leerDelPapel({ daño: (w) => (w.texto === "SUPER" ? { ...w, texto: "INTRUSA" } : w) }));
  const pg2 = ext.paginas.find((p) => p.numero === 2);
  assert.equal(pg2.palabras.filter((w) => w.texto === "INTRUSA").length, 0, "la descripción del renglón 4 no estaba vacía");
  assert.equal(pg2.palabras.filter((w) => w.texto === "SUPER").length, 1, "queda la de la base, una vez");
  assert.equal(filasDe(ext.paginas).length, 13, "y las fechas que sí faltaban se rellenaron igual");
});

test("NO RELLENA · una celda de FECHA con una fecha ILEGIBLE no está vacía: la fecha buena del recorte NO entra", () => {
  // El renglón 6 de la base trae su fecha de operación ilegible (`fecha-no-legible`, ruidosa): no es
  // una celda vacía, así que el recorte no la reemplaza — eso sería elegir entre dos lecturas.
  const V = refuerzoMudo((pg) => ({ ...pg, palabras: [...pg.palabras, { x: 46, x2: 107.6, y: 168, texto: "1l-Jul-2026" }] }));
  const ext = extenderConFranja(V, { ...CFG, filas: filasDe(V) }, leerDelPapel());
  const pg2 = ext.paginas.find((p) => p.numero === 2);
  assert.equal(pg2.palabras.filter((w) => w.texto === "11-Jul-2026").length, 0, "la fecha legible del recorte no reemplaza a la de la base");
  assert.equal(pg2.palabras.filter((w) => w.texto === "12-Jul-2026").length, 1, "la otra celda de ese renglón, que SÍ estaba vacía, se rellena");
  const e = lectura(ext.paginas);
  assert.equal(e.extraccion.filas.length, 12);
  assert.deepEqual(e.extraccion.omitidas.filter((o) => o.motivo === "fecha-no-legible").length, 1, "el renglón sigue ruidoso, no se cura en silencio");
});

test("NO TOCA · un renglón que la base YA captura no recibe nada, ni en sus celdas vacías", () => {
  // El renglón 10 se captura con su fecha de operación aunque le falte la de cargo: no se completa.
  const V = refuerzoMudo((pg) => ({ ...pg, palabras: pg.palabras.filter((w) => w.texto !== "20-Jul-2026") }));
  assert.ok(filasDe(V).some((f) => f.descripcion.includes("FERRETERIA")), "la base lo captura");
  const ext = extenderConFranja(V, { ...CFG, filas: filasDe(V) }, leerDelPapel());
  const pg2 = ext.paginas.find((p) => p.numero === 2);
  assert.equal(pg2.palabras.filter((w) => w.texto === "20-Jul-2026").length, 0, "el renglón capturado no se toca");
  assert.equal(ext.renglones, 7, "los otros siete sí");
  // Sin la lista de capturados la misma celda SÍ se rellenaría (el guard es lo que lo impide).
  const fr = franjaDeFechasYDescripcion(V, { ...CFG, filas: filasDe(V) });
  const sinGuard = rellenarCeldasVacias(V, fr, recortesDelPapel(fr), { filas: [] });
  assert.equal(sinGuard.paginas.find((p) => p.numero === 2).palabras.filter((w) => w.texto === "20-Jul-2026").length, 1);
});

// ─── NADA SALE DE SU RENGLÓN DIBUJADO ──────────────────────────────────────────────────────────

test("RENGLÓN · un recorte no aporta fuera de la franja, fuera de la tabla, ni a un renglón de OTRO tramo", () => {
  const V = refuerzoMudo();
  const fr = franjaDeFechasYDescripcion(V, { renglones: 5, celdas: 3, filas: filasDe(V) });
  const vacias = fr.tramos.map(() => ({ palabras: [] }));
  const intrusas = [
    { x: 520, x2: 560, y: 141, texto: "MONTO" },         // en la columna del importe: no es la franja
    { x: 60, x2: 90, y: 60, texto: "ARRIBA" },           // encima de la tabla
    { x: 60, x2: 90, y: 300, texto: "ENTRETABLAS" },     // entre la titular y la adicional
  ];
  const l1 = vacias.map((l, i) => (i === 0 ? { palabras: intrusas } : l));
  assert.equal(rellenarCeldasVacias(V, fr, l1, { filas: filasDe(V) }).palabras, 0);
  // El tramo 0 (renglones del encabezado al 4) trae una palabra del renglón 6, que es del tramo 1.
  assert.ok(fr.tramos[1].y0 <= 168 && 168 < fr.tramos[1].y1);
  const l2 = vacias.map((l, i) => (i === 0 ? { palabras: [{ x: 46, x2: 107.6, y: 168, texto: "11-Jul-2026" }] } : l));
  assert.equal(rellenarCeldasVacias(V, fr, l2, { filas: filasDe(V) }).palabras, 0, "sólo su propio tramo");
  assert.throws(() => rellenarCeldasVacias(V, fr, []), (e) => e.codigo === "lecturas-desalineadas");
});

test("ANCLA · con el tope del recorte corrido MEDIA CELDA, lo agregado toma la altura de la base en su renglón y la fila se arma", () => {
  // 7 pt sobre renglones de 14: más que la tolerancia de banda y lo bastante para que la reunión de
  // filas partidas (§B11-PARTIDA, que sólo junta piezas a menos de media celda) NO lo arregle por su
  // cuenta. Con 3.5 pt —lo medido en likeu 2026-08— §B11-PARTIDA ya reúne este papel, y el control de
  // abajo quedaría verde por la razón equivocada.
  const D = 7;
  const V = refuerzoMudo();
  const ext = extenderConFranja(V, { ...CFG, filas: filasDe(V) }, leerDelPapel({ deriva: D }));
  assert.equal(ext.anclados, 15, "las 15 celdas rellenadas, cada una trasladada");
  const pg2 = ext.paginas.find((p) => p.numero === 2);
  const fecha = pg2.palabras.find((w) => w.texto === "07-Jul-2026");
  const importe = pg2.palabras.find((w) => w.texto === "375.50");
  assert.equal(fecha.y, importe.y, "la fecha agregada queda a la altura del importe de la base");
  assert.equal(filasDe(ext.paginas).length, 13);
  // RÍGIDO: el renglón ALTO conserva su segunda línea DEBAJO (no se aplasta en una).
  const l1 = pg2.palabras.find((w) => w.texto === "13-Jul-2026");
  const l2 = pg2.palabras.find((w) => w.texto === "GUARDIA");
  assert.equal(l2.y - l1.y, 10, "la segunda línea de la descripción sigue 10 pt abajo");
  // CONTROL —el anclaje es lo que arma la fila—: lo MISMO agregado, a la altura que lo leyó el recorte,
  // deja los renglones partidos.
  const k = (w) => `${w.texto}@${w.x},${w.y},${w.x2}`;
  const deLaBase = new Set(V[1].palabras.map(k));
  // (Anclado, cada palabra agregada quedó D más arriba de donde la leyó el recorte: se la devuelve.)
  const sinAnclar = ext.paginas.map((pg) => pg.numero !== 2 ? pg : {
    ...pg, palabras: pg.palabras.map((w) => (deLaBase.has(k(w)) ? w : { ...w, y: w.y + D })),
  });
  assert.ok(filasDe(sinAnclar).length < 13, "sin el anclaje, la deriva de media celda deja renglones partidos");
});

test("ANCLA · POR CELDA: dos fechas que el recorte lee a alturas DISTINTAS quedan las dos a la altura del renglón (y la fila lleva la de OPERACIÓN)", () => {
  // MEDIDO con Vision de verdad sobre el PDF de imagen sintético: en el recorte, las dos fechas de un
  // renglón salen con cajas de línea a casi 4 pt una de otra. Trasladadas juntas, como un bloque, la
  // de CARGO quedaría a la altura del importe y la de operación 4 pt abajo: la banda abriría con la
  // fecha equivocada y la fila entraría con ella. El cuadre no lo ve; esto sí.
  const pares = new Set(["08", "10", "12", "14", "16", "18", "26"].map((d) => `${d}-Jul-2026`));
  const V = refuerzoMudo();
  const ext = extenderConFranja(V, { ...CFG, filas: filasDe(V) },
    leerDelPapel({ daño: (w) => (pares.has(w.texto) ? { ...w, y: w.y - 3.8 } : w) }));
  const pg2 = ext.paginas.find((p) => p.numero === 2);
  for (const [op, cargo] of [["07-Jul-2026", "08-Jul-2026"], ["25-Jul-2026", "26-Jul-2026"]]) {
    const a = pg2.palabras.find((w) => w.texto === op), b = pg2.palabras.find((w) => w.texto === cargo);
    assert.equal(a.y, b.y, `${op} y ${cargo}, cada una en su celda, a la MISMA altura`);
  }
  assert.deepEqual(filasDe(ext.paginas).map(firmaFila).sort(), lectura(papel()).extraccion.filas.map(firmaFila).sort(),
    "cada fila con la fecha de OPERACIÓN, la descripción y el importe del papel");
});

test("ANCLA · RÍGIDO dentro de la celda: una descripción de DOS líneas que la base no tenía sigue siendo de dos líneas", () => {
  // El renglón 7 (alto): la base no trae ni sus fechas ni NINGUNA de las dos líneas de la descripción.
  const V = refuerzoMudo((pg) => ({ ...pg, palabras: pg.palabras.filter((w) => !enDescripcion(w, 180, 204)) }));
  const ext = extenderConFranja(V, { ...CFG, filas: filasDe(V) }, leerDelPapel({ deriva: 7 }));
  const pg2 = ext.paginas.find((p) => p.numero === 2);
  const l1 = pg2.palabras.find((w) => w.texto === "FARMACIA");
  const l2 = pg2.palabras.find((w) => w.texto === "GUARDIA");
  assert.equal(l1.y, pg2.palabras.find((w) => w.texto === "89.90").y, "la primera línea, a la altura del importe");
  assert.equal(l2.y - l1.y, 10, "la segunda, 10 pt abajo como en el papel: no se aplastan en una banda");
  const delPapel = filasDe(papel()).find((f) => f.descripcion.startsWith("FARMACIA")).descripcion;
  assert.ok(filasDe(ext.paginas).some((f) => f.descripcion === delPapel), "la fila lleva la descripción del papel, sin barajar");
});

test("ANCLA · si trasladar una celda sacara una palabra de su renglón dibujado, ESA celda no se traslada", () => {
  const V = refuerzoMudo();
  const fr = franjaDeFechasYDescripcion(V, { ...CFG, filas: filasDe(V) });
  const titular = fr.regiones[0];
  // El renglón 7 (alto, 180…204): en la base, sólo el importe y MUY abajo (tope 195). El recorte trae
  // la fecha arriba (tope 181) y una descripción de dos líneas (topes 181 y 194): trasladada +14, su
  // segunda línea iría a 208, al renglón 8. La fecha, sola en su celda, sí se traslada.
  const base = V.map((pg) => pg.numero !== 2 ? pg : {
    ...pg, palabras: pg.palabras.filter((w) => !(w.y >= 180 && w.y < 204)).concat([{ x: 546.4, x2: 580, y: 195, texto: "89.90" }]),
  });
  const lecturas = fr.tramos.map((t) => ({ palabras: t.region === 0
    ? [{ x: 46, x2: 107.6, y: 181, texto: "13-Jul-2026" }, { x: 186, x2: 230, y: 181, texto: "PRIMERA" }, { x: 186, x2: 230, y: 194, texto: "SEGUNDA" }] : [] }));
  const r = rellenarCeldasVacias(base, fr, lecturas, { filas: filasDe(base) });
  const pg2 = r.paginas.find((p) => p.numero === 2);
  const y = (t) => pg2.palabras.find((w) => w.texto === t).y;
  assert.equal(r.anclados, 1, "sólo la celda de la fecha");
  assert.equal(y("13-Jul-2026"), 195, "la fecha, a la altura del importe");
  assert.deepEqual([y("PRIMERA"), y("SEGUNDA")], [181, 194], "la descripción, donde la leyó el recorte");
  for (const t of ["13-Jul-2026", "PRIMERA", "SEGUNDA"]) {
    assert.equal(renglonDelTope(titular.bordes, y(t)), renglonDelTope(titular.bordes, 185), `${t} queda en el renglón 7`);
  }
});

// ─── EL TOPE QUE ASOMA: el renglón de una palabra se decide con la tolerancia de banda ────────

test("TOPE · un tope que asoma hasta la tolerancia de banda sobre la raya es del renglón que abre ahí", () => {
  const bordes = [96, 110, 124];
  assert.equal(renglonDelTope(bordes, 108), 1, "2 pt arriba del borde 110: renglón de abajo");
  assert.equal(renglonDelTope(bordes, 110 - TOL_BANDA), 1, "justo a la tolerancia: abajo");
  assert.equal(renglonDelTope(bordes, 110 - TOL_BANDA - 0.01), 0, "más arriba: el de arriba");
  assert.equal(renglonDelTope(bordes, 124 - TOL_BANDA), 1, "el último renglón es cerrado abajo");
  assert.equal(renglonDelTope(bordes, 124 - TOL_BANDA + 0.01), -1, "fuera de la tabla");
  assert.equal(renglonDelTope(bordes, 96 - TOL_BANDA - 0.01), -1);
  assert.equal(renglonDelTope(bordes, NaN), -1);
});

test("TOPE · una descripción de la base que ASOMA 3.5 pt sobre su raya sigue siendo de SU renglón: su celda no está vacía", () => {
  // Medido sobre likeu 2026-08 (Vision 600): los topes caen hasta 2 pt arriba del borde de su renglón.
  const V = refuerzoMudo((pg) => ({ ...pg, palabras: pg.palabras.map((w) => (w.texto === "SUPER" || w.texto === "SINTETICO") && w.y === 140 ? { ...w, y: 136.5 } : w) }));
  const ext = extenderConFranja(V, { ...CFG, filas: filasDe(V) },
    leerDelPapel({ daño: (w) => (w.texto === "SUPER" ? { ...w, texto: "INTRUSA" } : w) }));
  const pg2 = ext.paginas.find((p) => p.numero === 2);
  assert.equal(pg2.palabras.filter((w) => w.texto === "INTRUSA").length, 0, "con el tope crudo, la celda del renglón 4 parecería vacía");
  // CONTROL: el renglón de arriba (el 3) NO cuenta como mudo por esa palabra que asoma: sigue capturado igual.
  assert.ok(filasDe(ext.paginas).some((f) => f.descripcion.includes("TIENDA SINTETICA TRES")));
});

// ─── QUÉ SE RELEE ──────────────────────────────────────────────────────────────────────────────

test("SELECCIÓN · la franja son las TRES celdas iniciales del detalle: del borde izquierdo a la raya que abre el SIGNO", () => {
  const V = refuerzoMudo();
  const fr = franjaDeFechasYDescripcion(V, { ...CFG, filas: filasDe(V) });
  assert.equal(fr.ok, true);
  assert.equal(fr.tablas, 2);
  for (const r of fr.regiones) {
    assert.equal(r.numero, 2);
    assert.ok(Math.abs(r.x0 - 44) < 0.5, "x0 = el borde izquierdo de la tabla");
    assert.ok(Math.abs(r.x1 - 490) < 0.5, "x1 = la vertical que abre la celda del signo");
    assert.equal(r.columnas.length, 4, "tres celdas: cuatro verticales");
  }
  assert.equal(fr.regiones[0].bordes.length, 14, "la titular: encabezado + 12 renglones, cortados en sus rayas");
  // Ni la portada, ni el pie, ni la sección a meses (otras firmas) entran.
  assert.ok(fr.regiones.every((r) => r.y0 >= 81 && r.y1 <= 337));
});

test("TRAMOS · de ≤ N renglones, los mismos cortes que la columna, y con tramos chicos la cura es la MISMA", () => {
  const V = refuerzoMudo();
  const fr = franjaDeFechasYDescripcion(V, { renglones: 5, celdas: 3, filas: filasDe(V) });
  assert.deepEqual(fr.tramos.map((t) => t.region), [0, 0, 0, 1], "13 renglones de la titular en 5+5+3; la adicional, 1");
  assert.deepEqual(fr.tramos.map((t) => t.cierra), [false, false, true, true]);
  const r0 = fr.tramos.filter((t) => t.region === 0);
  for (let i = 1; i < r0.length; i++) assert.equal(r0[i].y0, r0[i - 1].y1, "contiguos");
  const ext = rellenarCeldasVacias(V, fr, recortesDelPapel(fr), { filas: filasDe(V) });
  assert.equal(lectura(ext.paginas).verificacion.ok, true);
});

// ─── CIEGO NO ES VERDE ─────────────────────────────────────────────────────────────────────────

test("NEGATIVAS · sin capa vectorial, sin filas de referencia, sin celdas suficientes o mal configurada: no se arma", () => {
  const V = refuerzoMudo();
  const filas = filasDe(V);
  const sinRayas = V.map(({ rayas, ...pg }) => pg);
  assert.deepEqual(franjaDeFechasYDescripcion(sinRayas, { ...CFG, filas }), { ok: false, motivo: "sin-tabla-dibujada" });
  assert.deepEqual(franjaDeFechasYDescripcion(V, { ...CFG, filas: [] }), { ok: false, motivo: "sin-filas-de-referencia" });
  assert.deepEqual(franjaDeFechasYDescripcion(V, { renglones: 20, celdas: 5, filas }), { ok: false, motivo: "rejilla-sin-franja" },
    "cinco celdas iniciales serían la tabla entera (la página completa con otro nombre)");
  assert.equal(franjaDeFechasYDescripcion(V, { renglones: 20, celdas: 4, filas }).ok, true, "con una celda a la derecha, sí");
  for (const mal of [{ renglones: 0, celdas: 3 }, { renglones: 20, celdas: 0 }, { renglones: 2.5, celdas: 3 }, { renglones: 20, celdas: "3" }]) {
    assert.deepEqual(franjaDeFechasYDescripcion(V, { ...mal, filas }), { ok: false, motivo: "configuracion-invalida" });
  }
  for (const m of ["sin-tabla-dibujada", "sin-filas-de-referencia", "rejilla-sin-franja", "configuracion-invalida", "detalle-ambiguo"]) {
    assert.ok(NEGATIVAS_DE_FRANJA[m], `glosa para ${m}`);
  }
  // `extenderConFranja` no lee nada si no hay franja.
  let leidas = 0;
  assert.deepEqual(extenderConFranja(sinRayas, { ...CFG, filas }, () => { leidas++; return []; }), { ok: false, motivo: "sin-tabla-dibujada" });
  assert.equal(leidas, 0);
});

test("GEOMETRÍA · las rayas DENTRO de un `Do` (la forma del documento real) dan la MISMA franja", () => {
  const filas = filasDe(papel());
  assert.deepEqual(franjaDeFechasYDescripcion(conRayas(PAPEL, { rayasEnForma: true }), { ...CFG, filas }),
    franjaDeFechasYDescripcion(papel(), { ...CFG, filas }));
});

test("BANDAS · `agruparFilas` sigue usando la MISMA tolerancia que la franja (una sola definición del 3)", () => {
  const a = [{ x: 0, x2: 1, y: 100, texto: "a" }, { x: 2, x2: 3, y: 100 + TOL_BANDA, texto: "b" }];
  assert.equal(agruparFilas(a).length, 1);
  assert.equal(agruparFilas([a[0], { ...a[1], y: 100 + TOL_BANDA + 0.01 }]).length, 2);
  const fuente = readFileSync(new URL("./pdf-estado/paginas.mjs", import.meta.url), "utf8");
  assert.match(fuente, /export function agruparFilas\(palabras, tol = TOL_BANDA\)/);
});

// ─── LA DECLARACIÓN: lista cerrada, con el motor y el dpi del refuerzo ─────────────────────────

test("PERFIL · la relectura de la franja la declara SÓLO santander-crédito, con el motor y el dpi de SU refuerzo", () => {
  const conFranja = Object.entries(PERFILES).filter(([, p]) => p.relecturaFranjaOcr != null).map(([k]) => k);
  assert.deepEqual(conFranja, ["santander-crédito"]);
  for (const inst of ["santander/Unique Rewards", "santander/likeu", "santander/Fiesta Rewards"]) {
    const ref = refuerzoDetalleOcrDeArtefacto({ institucion: inst });
    assert.deepEqual(relecturaFranjaDeArtefacto({ institucion: inst }), { renglones: 20, celdas: 3, motor: ref.motor, dpi: ref.dpi });
  }
  for (const inst of ["_cuentas/santander", "hsbc", "bbva", "amex"]) {
    assert.equal(relecturaFranjaDeArtefacto({ institucion: inst }), null, inst);
  }
  const antes = PERFILES.bbva;
  try {
    PERFILES.bbva = { ...antes, relecturaFranjaOcr: { renglones: 20, celdas: 3 } };
    assert.equal(relecturaFranjaDeArtefacto({ institucion: "bbva" }), null, "sin refuerzoDetalleOcr ⇒ null");
    PERFILES.bbva = { ...antes, refuerzoDetalleOcr: { motor: "vision", dpi: 600 }, relecturaFranjaOcr: { renglones: 20, celdas: 3.5 } };
    assert.equal(relecturaFranjaDeArtefacto({ institucion: "bbva" }), null, "unas celdas no enteras ⇒ null");
  } finally { PERFILES.bbva = antes; }
  assert.equal(relecturaFranjaDeArtefacto({ institucion: "bbva", override: "no-existe" }), null, "NO TIRA");
});

// ─── EL CLI: cuarto intento tras la columna, y la base del carril manual (por sintaxis) ────────

test("SINTAXIS · el CLI la corre DESPUÉS de la columna, sólo si no se adoptó, sobre el REFUERZO y con la compuerta del refuerzo", () => {
  const CLI = fuenteDeLaParte("refuerzos");
  const comando = fuenteDelComando();
  const iCol = CLI.indexOf("relecturaColumnaDeArtefacto({ institucion: args.institucion, override: args.perfil })");
  const iFr = CLI.indexOf("? relecturaFranjaDeArtefacto({ institucion: args.institucion, override: args.perfil })");
  const iRefuerzos = comando.indexOf("extraerConRefuerzos(");
  const iManual = comando.indexOf("// ─── EL CARRIL MANUAL (§manual)");
  const iRechazo = comando.indexOf("if (!r.ok) {");
  assert.ok(iCol > 0 && iFr > iCol && iRefuerzos > 0 && iRefuerzos < iManual && iManual < iRechazo, "después de la columna y ANTES del rechazo del extractor");
  assert.match(CLI, /refuerzoDelPerfil && disparoRefuerzo && !baseRefuerzo && refuerzoMotivo !== "aplicado" && !columnaAdoptada\s*\?\s*relecturaFranjaDeArtefacto/,
    "sólo con disparo, sin --base-refuerzo, si el refuerzo NO se adoptó y la columna TAMPOCO");
  assert.match(CLI.slice(CLI.indexOf("const columnaDelPerfil"), iFr), /columnaAdoptada = true;/, "la columna lo marca cuando se adopta");
  const bloque = CLI.slice(iFr);
  assert.match(bloque, /extenderConFranja\(refuerzoLeido\.paginas,/, "la base es la lectura del REFUERZO");
  assert.match(bloque, /reforzarLecturaPorCuadre\(\{\s*paginas, refuerzo: ext\.paginas, perfil, periodo: args\.periodo, opcionesMovimiento,\s*\}\)/,
    "la MISMA compuerta, contra la PRIMERA lectura");
  assert.match(bloque, /relectura de la franja de fechas y descripción: motor/, "se anuncia");
  assert.match(CLI, /const leerFranja = \(cfg\) => \(tramos\) => leerRecortes\(args\.file, \{\s*recortes: tramos, motor: cfg\.motor, lang: args\.lang \|\| LANG_OCR, dpi: cfg\.dpi \?\? undefined,/,
    "con el motor y el dpi del refuerzo; un dpi ausente llega como undefined, nunca null");
  assert.equal(/BANDERAS = new Set\(\[[^\]]*"franja/.test(fuenteDeLaFamilia()), false, "NO es una bandera de CLI: la declara el perfil");
});

test("SINTAXIS · con --base-refuerzo la base del carril manual es la extendida, SIN compuerta y SIN la columna", () => {
  const CLI = fuenteDeLaParte("refuerzos");
  const i0 = CLI.indexOf("if (refuerzoDelPerfil && disparoRefuerzo && baseRefuerzo) {");
  const i1 = CLI.indexOf("if (refuerzoDelPerfil && disparoRefuerzo && !baseRefuerzo) {");
  assert.ok(i0 > 0 && i1 > i0);
  const bloque = CLI.slice(i0, i1);
  // La CONDICIÓN, no sólo el texto (un `if (false)` dejaría el llamado escrito y la base sin extender).
  assert.match(bloque, /const franjaManual = relecturaFranjaDeArtefacto\(\{ institucion: args\.institucion, override: args\.perfil \}\);\s*if \(franjaManual\) \{/);
  assert.match(bloque, /paginas = ext\.paginas;\s*r = rExt;/, "la extendida REEMPLAZA a la base del carril");
  assert.match(bloque, /extenderConFranja\(paginas, \{ renglones: franjaManual\.renglones, celdas: franjaManual\.celdas, filas: filasBase \}, leerFranja\(franjaManual\)\)/,
    "la franja sobre la base del refuerzo, con las filas que ella captura");
  assert.doesNotMatch(bloque, /reforzarLecturaPorCuadre/, "sin compuerta: el juez es el del carril manual");
  assert.doesNotMatch(bloque, /releerColumna/, "la columna (una PARTICIÓN, que puede quitar) no entra a la base");
  assert.match(bloque, /if \(!rExt\.ok\) \{/, "una extendida que no se deja extraer no reemplaza a la base");
  assert.match(bloque, /base del carril manual: la del refuerzo \+ la franja/, "se anuncia");
});
