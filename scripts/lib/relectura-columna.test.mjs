// relectura-columna.test — SPEC-F2§B11-COLUMNA: cuando la producción y el refuerzo de página
// completa ya fallaron, se RELEE SÓLO la columna de importes del detalle con el MISMO motor y dpi del
// refuerzo, recortada por la tabla dibujada en tramos de ≤ N renglones, y se combina como una
// PARTICIÓN. Se adopta SÓLO con la compuerta del refuerzo (cuadre exacto, los dos lados).
//
// Material 100% SINTÉTICO: `estado-santander-credito-columna-muda.xhtml` es el PAPEL completo (cuadra
// exacto). La forma medida del defecto —Vision 600 a página completa lee fecha y descripción y NO
// devuelve los importes de una franja de la columna (unique 2026-06)— se fabrica acá quitándole al
// papel las palabras de esa franja de la columna; los recortes se simulan con las palabras del papel
// dentro de cada tramo (con su tope corrido, como lo devuelve un recorte). Vision no corre en CI
// (ubuntu): su mitad impura la ejercita `tests/herramientas/falsar-relectura-columna.sh`.
//
// LO QUE ESTE ARCHIVO TIENE QUE PODER PONER ROJO:
//   · que la columna releída deje de completar el detalle (el defecto vuelve);
//   · que una relectura que NO cuadra exacto se adopte, o que borre el rechazo original (la negativa);
//   · que se relea una tabla que no es el detalle (la portada, el pie, la sección a meses);
//   · que un tramo pase de N renglones, o que un borde compartido meta una palabra dos veces;
//   · que la columna se lea sin la tabla dibujada (ciego no es verde);
//   · que el CLI la corra antes de que el refuerzo falle, o con otra compuerta.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePaginas, PERFILES, detalleGeometricoSantanderCredito } from "./pdf-estado.mjs";
import { rayasDelPdf } from "./pdf-rayas.mjs";
import { estadoDeLectura, reforzarLecturaPorCuadre } from "./reforzar-lectura.mjs";
import {
  columnaDeImportes, tablasDelDetalle, regionesLeidas, releerColumna, NEGATIVAS_DE_COLUMNA,
} from "./relectura-columna.mjs";
import { relecturaColumnaDeArtefacto, refuerzoDetalleOcrDeArtefacto } from "./perfil-de-artefacto.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";
import { fuenteDelComando, fuenteDeLaParte, fuenteDeLaFamilia } from "../../tests/herramientas/fuente-ingesta-pdf.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, "..", "..", "tests", "fixtures", "pdf-estado");
const PAPEL = readFileSync(join(FIX, "estado-santander-credito-columna-muda.xhtml"), "utf8");
const perfil = PERFILES["santander-crédito"];
const PERIODO = "2026-07";
const CFG = { renglones: 20, celdas: 2 };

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
/** ¿cae el centro de la palabra en la columna del monto (x ≥ 490) y su tope en [y0, y1)? */
const enFranja = (w, y0, y1) => (w.x + w.x2) / 2 >= 490 && w.y >= y0 && w.y < y1;

/**
 * LA FORMA MEDIDA DEL DEFECTO: la lectura de página completa (el refuerzo) lee fecha y descripción y
 * NO devuelve los importes de UNA franja de la columna — acá, los renglones 3 a 6 de la titular
 * (topes 124…180) y el único renglón de la adicional (tope 258). Todo lo demás, igual al papel.
 */
function refuerzoMudo() {
  return papel().map((pg) => pg.numero !== 2 ? pg : {
    ...pg, palabras: pg.palabras.filter((w) => !enFranja(w, 124, 180) && !enFranja(w, 255, 262)),
  });
}

/** La producción (tesseract): el papel con UN importe inflado — la firma `sobra` del caso real. */
function produccionInflada() {
  return papel().map((pg) => pg.numero !== 2 ? pg : {
    ...pg, palabras: pg.palabras.map((w) => (w.texto === "375.50" ? { ...w, texto: "875.50" } : w)),
  });
}

/**
 * Lo que devolverían los RECORTES: las palabras del PAPEL dentro de cada tramo, en puntos de página
 * y con el tope corrido medio punto (un recorte arma sus líneas por su cuenta). `daño` deja
 * modificar el texto de alguna palabra para fabricar una relectura que NO cuadra.
 */
function recortesDelPapel(col, { daño = (w) => w, deriva = 0.5 } = {}) {
  const pg2 = papel();
  return col.tramos.map((t) => {
    const pg = pg2.find((p) => p.numero === t.numero);
    const palabras = pg.palabras
      .filter((w) => { const cx = (w.x + w.x2) / 2; return cx >= t.x0 && cx <= t.x1 && w.y >= t.y0 && w.y < t.y1; })
      .map((w) => daño({ ...w, y: w.y + deriva }));
    return { ...t, palabras };
  });
}

// ─── la premisa: el papel cuadra, el refuerzo mudo y la producción inflada no ─────────────────

test("PREMISA · el papel CUADRA; el refuerzo sin la franja FALTA; la producción inflada SOBRA", () => {
  const p = lectura(papel());
  assert.equal(p.extraccion.filas.length, 9);
  assert.deepEqual([p.verificacion.ok, p.lados.cargos, p.lados.pagos], [true, "cuadra", "cuadra"]);
  const v = lectura(refuerzoMudo());
  assert.equal(v.extraccion.ok, true);
  assert.equal(v.extraccion.filas.length, 4, "los 5 renglones de la franja muda no son candidatos");
  assert.equal(v.verificacion.ok, false);
  assert.equal(v.lados.cargos, "falta");
  const t = lectura(produccionInflada());
  assert.equal(t.verificacion.ok, false);
  assert.equal(t.lados.cargos, "sobra");
  // …y la compuerta del refuerzo NO adopta la página completa: ése es el disparo de este carril.
  const sel = reforzarLecturaPorCuadre({ paginas: produccionInflada(), refuerzo: refuerzoMudo(), perfil, periodo: PERIODO });
  assert.equal(sel.aplicado, false);
  assert.equal(sel.motivo, "refuerzo-descuadra");
});

// ─── la cura, por la cadena entera ─────────────────────────────────────────────────────────────

test("CURA · releer la columna completa el detalle y la compuerta lo ADOPTA: 9 filas, cuadre exacto, los dos lados", () => {
  const V = refuerzoMudo();
  const col = columnaDeImportes(V, { ...CFG, filas: lectura(V).extraccion.filas });
  assert.equal(col.ok, true);
  const C = releerColumna(V, col, recortesDelPapel(col));
  const sel = reforzarLecturaPorCuadre({ paginas: produccionInflada(), refuerzo: C, perfil, periodo: PERIODO });
  assert.equal(sel.aplicado, true);
  assert.equal(sel.motivo, null);
  assert.equal(sel.paginas, C, "se adopta la lectura con la columna releída, entera");
  assert.equal(sel.estado.extraccion.filas.length, 9);
  assert.deepEqual([sel.estado.verificacion.ok, sel.estado.lados.cargos, sel.estado.lados.pagos], [true, "cuadra", "cuadra"]);
});

test("CURA · fuera de la columna la lectura es LA DEL REFUERZO, byte a byte (una partición, no una mezcla)", () => {
  const V = refuerzoMudo();
  const col = columnaDeImportes(V, { ...CFG, filas: lectura(V).extraccion.filas });
  const C = releerColumna(V, col, recortesDelPapel(col));
  const enColumna = (pg, w) => col.regiones.some((r) => r.numero === pg.numero
    && (w.x + w.x2) / 2 >= r.x0 && (w.x + w.x2) / 2 <= r.x1 && w.y >= r.y0 && w.y <= r.y1);
  for (const [i, pg] of C.entries()) {
    const fuera = (p) => p.palabras.filter((w) => !enColumna(p, w)).map((w) => `${w.texto}@${w.x},${w.y}`).sort();
    assert.deepEqual(fuera(pg), fuera(V[i]), `página ${pg.numero}: lo de fuera de la columna no se toca`);
    assert.equal(pg.rayas, V[i].rayas, "la capa vectorial viaja con la página");
  }
  // y dentro de la columna, NINGUNA palabra de la página completa sobrevive: manda el recorte.
  const dentroDeC = C.flatMap((pg) => pg.palabras.filter((w) => enColumna(pg, w)));
  assert.ok(dentroDeC.length > 0);
  assert.ok(dentroDeC.every((w) => !Number.isInteger(w.y)), "todo lo de la columna trae el tope del recorte (deriva 0.5)");
});

// ─── LA NEGATIVA: una relectura que no cuadra exacto NO se adopta y el rechazo se conserva ────

test("NEGATIVA · una columna releída con UN importe distinto descuadra: NO se adopta y queda la PRIMERA", () => {
  const V = refuerzoMudo();
  const T = produccionInflada();
  const col = columnaDeImportes(V, { ...CFG, filas: lectura(V).extraccion.filas });
  const C = releerColumna(V, col, recortesDelPapel(col, { daño: (w) => (w.texto === "600.00" ? { ...w, texto: "500.00" } : w) }));
  const sel = reforzarLecturaPorCuadre({ paginas: T, refuerzo: C, perfil, periodo: PERIODO });
  assert.equal(sel.aplicado, false);
  assert.equal(sel.motivo, "refuerzo-descuadra");
  assert.equal(sel.paginas, T, "se conserva la lectura de producción…");
  const primera = lectura(sel.paginas);
  assert.equal(primera.verificacion.ok, false, "…y con ella su rechazo original");
  assert.equal(primera.lados.cargos, "sobra", "el rechazo que sale es el de la producción, no el de la columna");
});

test("NEGATIVA · una columna releída que PIERDE un renglón (la falla propia medida) NO se adopta", () => {
  const V = refuerzoMudo();
  const T = produccionInflada();
  const col = columnaDeImportes(V, { ...CFG, filas: lectura(V).extraccion.filas });
  // El recorte partió un importe en dos tokens: medido en un mes que hoy entra (unique 2026-09).
  const lecturas = recortesDelPapel(col).map((l) => ({
    ...l, palabras: l.palabras.flatMap((w) => (w.texto === "89.90" ? [{ ...w, x2: w.x + 10, texto: "89" }, { ...w, x: w.x + 12, texto: ".90" }] : [w])),
  }));
  const sel = reforzarLecturaPorCuadre({ paginas: T, refuerzo: releerColumna(V, col, lecturas), perfil, periodo: PERIODO });
  assert.equal(sel.aplicado, false);
  assert.equal(sel.paginas, T);
  assert.equal(sel.estado.extraccion.filas.length, 8, "la fila con el importe partido no entra");
});

test("NEGATIVA · un mes cuya producción YA cuadra no dispara: la columna no puede cambiarlo", () => {
  const V = refuerzoMudo();
  const col = columnaDeImportes(V, { ...CFG, filas: lectura(V).extraccion.filas });
  const C = releerColumna(V, col, recortesDelPapel(col, { daño: (w) => (w.texto === "250.00" ? { ...w, texto: "260.00" } : w) }));
  const sel = reforzarLecturaPorCuadre({ paginas: papel(), refuerzo: C, perfil, periodo: PERIODO });
  assert.equal(sel.aplicado, false);
  assert.equal(sel.motivo, "primera-ya-cuadra");
});

// ─── QUÉ SE RELEE: el detalle, y sólo el detalle ───────────────────────────────────────────────

test("SELECCIÓN · la «primera rejilla con tres filas fechadas» es la PORTADA (la trampa medida); el detalle lo señalan los movimientos", () => {
  const V = refuerzoMudo();
  // Lo que ya existía (§B11-GEO) elige la tabla de la portada: en unique 2026-06 eso es MEDIDO.
  assert.deepEqual(detalleGeometricoSantanderCredito(V).rejillas.map((r) => r.pagina), [1]);
  const det = tablasDelDetalle(V, lectura(V).extraccion.filas);
  assert.equal(det.ok, true);
  assert.deepEqual(det.tablas.map((t) => [t.pagina, t.rejilla.columnas.length]), [[2, 6], [2, 6]],
    "la titular y la ADICIONAL (misma firma), y ni el pie ni la sección a meses");
});

test("SELECCIÓN · la columna son las DOS celdas finales: desde la raya que abre el SIGNO hasta el borde", () => {
  const V = refuerzoMudo();
  const col = columnaDeImportes(V, { ...CFG, filas: lectura(V).extraccion.filas });
  assert.equal(col.tablas, 2);
  for (const r of col.regiones) {
    assert.equal(r.numero, 2);
    assert.ok(Math.abs(r.x0 - 490) < 0.5, "x0 = la vertical que abre la celda del signo");
    assert.ok(Math.abs(r.x1 - 584.3) < 0.5, "x1 = el borde derecho de la tabla");
  }
  // Con UNA celda declarada, el recorte arrancaría en la raya del importe (503).
  const una = columnaDeImportes(V, { renglones: 20, celdas: 1, filas: lectura(V).extraccion.filas });
  assert.ok(Math.abs(una.regiones[0].x0 - 503) < 0.5);
});

test("SELECCIÓN · el pie y su total NO se releen: los totales salen de la página completa", () => {
  const V = refuerzoMudo();
  const col = columnaDeImportes(V, { ...CFG, filas: lectura(V).extraccion.filas });
  // Un recorte que (indebidamente) trajera un pie distinto no puede entrar: no cae en ninguna región.
  const lecturas = recortesDelPapel(col).map((l, i) => i === 0
    ? { ...l, palabras: [...l.palabras, { x: 535.2, x2: 580, y: 284.5, texto: "9,999.99" }] } : l);
  const C = releerColumna(V, col, lecturas);
  assert.equal(C[1].palabras.filter((w) => w.texto === "9,999.99").length, 0);
  assert.equal(lectura(C).totales.cargos, lectura(V).totales.cargos, "el pie es el de la página completa");
});

test("TRAMOS · de ≤ N renglones, cortados en las rayas horizontales, contiguos y cubriendo la tabla", () => {
  const V = refuerzoMudo();
  const filas = lectura(V).extraccion.filas;
  const col = columnaDeImportes(V, { renglones: 3, celdas: 2, filas });
  // titular: encabezado + 8 renglones = 9 → 3 tramos de 3; adicional: 2 → 1 tramo.
  assert.deepEqual(col.tramos.map((t) => t.region), [0, 0, 0, 1]);
  const bordes = [96, 110, 124, 138, 152, 166, 180, 194];
  for (const t of col.tramos.filter((x) => x.region === 0)) {
    const dentro = bordes.filter((y) => y > t.y0 + 0.5 && y < t.y1 - 0.5).length;
    assert.ok(dentro + 1 <= 3, `un tramo no pasa de 3 renglones (tiene ${dentro + 1})`);
  }
  const r0 = col.tramos.filter((t) => t.region === 0);
  assert.equal(r0[0].y0, col.regiones[0].y0);
  assert.equal(r0[r0.length - 1].y1, col.regiones[0].y1);
  for (let i = 1; i < r0.length; i++) assert.equal(r0[i].y0, r0[i - 1].y1, "contiguos: el borde de uno es el del siguiente");
  assert.deepEqual(r0.map((t) => t.cierra), [false, false, true]);
  // y con los tramos chicos la cura es la MISMA.
  const C = releerColumna(V, col, recortesDelPapel(col));
  assert.equal(lectura(C).verificacion.ok, true);
});

test("TRAMOS · un borde COMPARTIDO no mete la misma palabra dos veces (semiabierto, salvo el último)", () => {
  const V = refuerzoMudo();
  const col = columnaDeImportes(V, { renglones: 3, celdas: 2, filas: lectura(V).extraccion.filas });
  const [t0, t1] = col.tramos;
  const enBorde = { x: 546, x2: 580, y: t0.y1, texto: "BORDE" };
  const lecturas = col.tramos.map(() => ({ palabras: [] }));
  lecturas[0].palabras.push(enBorde);
  lecturas[1].palabras.push(enBorde);
  const reg = regionesLeidas(col, lecturas);
  assert.equal(reg[0].palabras.filter((w) => w.texto === "BORDE").length, 1, "sólo el tramo de abajo la toma");
  assert.equal(t1.y0, t0.y1);
  // El borde de abajo de la tabla es CERRADO: una palabra justo ahí no se pierde.
  const ult = col.tramos[2];
  const l2 = col.tramos.map(() => ({ palabras: [] }));
  l2[2].palabras.push({ x: 546, x2: 580, y: ult.y1, texto: "FONDO" });
  assert.equal(regionesLeidas(col, l2)[0].palabras.length, 1);
});

test("TRAMOS · un recorte NO arrastra palabras de fuera de su rectángulo (ni de la descripción)", () => {
  const V = refuerzoMudo();
  const col = columnaDeImportes(V, { ...CFG, filas: lectura(V).extraccion.filas });
  const lecturas = col.tramos.map(() => ({ palabras: [{ x: 200, x2: 240, y: 130, texto: "INTRUSA" }] }));
  assert.equal(regionesLeidas(col, lecturas).flatMap((r) => r.palabras).length, 0);
  assert.throws(() => regionesLeidas(col, []), (e) => e.codigo === "lecturas-desalineadas");
});

// ─── CIEGO NO ES VERDE ─────────────────────────────────────────────────────────────────────────

test("NEGATIVAS · sin capa vectorial, sin filas de referencia, sin columnas suficientes o mal configurada: no se arma", () => {
  const V = refuerzoMudo();
  const filas = lectura(V).extraccion.filas;
  const sinRayas = V.map(({ rayas, ...pg }) => pg);
  assert.deepEqual(columnaDeImportes(sinRayas, { ...CFG, filas }), { ok: false, motivo: "sin-tabla-dibujada" });
  assert.deepEqual(columnaDeImportes(V, { ...CFG, filas: [] }), { ok: false, motivo: "sin-filas-de-referencia" });
  assert.deepEqual(columnaDeImportes(V, { renglones: 20, celdas: 5, filas }), { ok: false, motivo: "rejilla-sin-columna-de-importes" });
  for (const mal of [{ renglones: 0, celdas: 2 }, { renglones: 20, celdas: 0 }, { renglones: 1.5, celdas: 2 }, { renglones: "20", celdas: 2 }]) {
    assert.deepEqual(columnaDeImportes(V, { ...mal, filas }), { ok: false, motivo: "configuracion-invalida" });
  }
  for (const m of ["sin-tabla-dibujada", "sin-filas-de-referencia", "rejilla-sin-columna-de-importes", "configuracion-invalida", "detalle-ambiguo"]) {
    assert.ok(NEGATIVAS_DE_COLUMNA[m], `glosa para ${m}`);
  }
});

test("NEGATIVAS · filas repartidas en igual número entre dos firmas: `detalle-ambiguo`, no se elige", () => {
  const V = refuerzoMudo();
  const pg1 = V.find((p) => p.numero === 1);
  const pg2 = V.find((p) => p.numero === 2);
  // una fila «capturada» dentro de la tabla de la portada y otra dentro del detalle
  const filas = [{ pagina: 1, y0: 202 }, { pagina: 2, y0: 98 }];
  assert.ok(pg1.rayas && pg2.rayas);
  assert.deepEqual(columnaDeImportes(V, { ...CFG, filas }), { ok: false, motivo: "detalle-ambiguo" });
});

test("GEOMETRÍA · las rayas DENTRO de un `Do` (la forma del documento real) dan la MISMA columna", () => {
  const plano = conRayas(PAPEL);
  const forma = conRayas(PAPEL, { rayasEnForma: true });
  const filas = lectura(plano).extraccion.filas;
  assert.deepEqual(columnaDeImportes(forma, { ...CFG, filas }), columnaDeImportes(plano, { ...CFG, filas }));
});

// ─── LA DECLARACIÓN: lista cerrada, con el motor y el dpi del refuerzo ─────────────────────────

test("PERFIL · la relectura la declara SÓLO santander-crédito, con el motor y el dpi de SU refuerzo", () => {
  const conColumna = Object.entries(PERFILES).filter(([, p]) => p.relecturaColumnaOcr != null).map(([k]) => k);
  assert.deepEqual(conColumna, ["santander-crédito"]);
  for (const inst of ["santander/Unique Rewards", "santander/likeu", "santander/Fiesta Rewards"]) {
    const ref = refuerzoDetalleOcrDeArtefacto({ institucion: inst });
    assert.deepEqual(relecturaColumnaDeArtefacto({ institucion: inst }), { renglones: 20, celdas: 2, motor: ref.motor, dpi: ref.dpi });
  }
  for (const inst of ["_cuentas/santander", "hsbc", "bbva", "amex"]) {
    assert.equal(relecturaColumnaDeArtefacto({ institucion: inst }), null, inst);
  }
  // Sin refuerzo no hay base que completar; un tramo de tamaño inventado no se acepta.
  const antes = PERFILES.bbva;
  try {
    PERFILES.bbva = { ...antes, relecturaColumnaOcr: { renglones: 20, celdas: 2 } };
    assert.equal(relecturaColumnaDeArtefacto({ institucion: "bbva" }), null, "sin refuerzoDetalleOcr ⇒ null");
    PERFILES.bbva = { ...antes, refuerzoDetalleOcr: { motor: "vision", dpi: 600 }, relecturaColumnaOcr: { renglones: "20", celdas: 2 } };
    assert.equal(relecturaColumnaDeArtefacto({ institucion: "bbva" }), null, "un renglones no entero ⇒ null");
  } finally { PERFILES.bbva = antes; }
  assert.equal(relecturaColumnaDeArtefacto({ institucion: "bbva", override: "no-existe" }), null, "NO TIRA");
});

// ─── EL CLI: tercer intento, sólo tras el refuerzo, con la MISMA compuerta (por sintaxis) ──────

test("SINTAXIS · el CLI la corre DESPUÉS del refuerzo, sólo si no se adoptó, y con la compuerta del refuerzo", () => {
  const CLI = fuenteDeLaParte("refuerzos");
  const comando = fuenteDelComando();
  const iRef = CLI.indexOf("refuerzo del detalle: motor");
  const iCol = CLI.indexOf("relecturaColumnaDeArtefacto({ institucion: args.institucion, override: args.perfil })");
  const iRefuerzos = comando.indexOf("extraerConRefuerzos(");
  assert.ok(iRef > 0 && iCol > iRef && iRefuerzos > 0 && iRefuerzos < comando.indexOf("if (!r.ok) {"), "después del refuerzo y ANTES del rechazo del extractor");
  assert.match(CLI, /refuerzoDelPerfil && disparoRefuerzo && !baseRefuerzo && refuerzoMotivo !== "aplicado"\s*\?\s*relecturaColumnaDeArtefacto/,
    "sólo con disparo, sin --base-refuerzo, y si el refuerzo NO se adoptó");
  const bloque = CLI.slice(iCol);
  assert.match(bloque, /reforzarLecturaPorCuadre\(\{\s*paginas, refuerzo: paginasColumna, perfil, periodo: args\.periodo, opcionesMovimiento,\s*\}\)/,
    "la MISMA compuerta, contra la PRIMERA lectura");
  assert.match(bloque, /dpi: columnaDelPerfil\.dpi \?\? undefined/, "un dpi ausente llega como undefined, nunca null");
  assert.match(bloque, /releerColumna\(refuerzoLeido\.paginas, col, lecturas\)/, "la base es la lectura del REFUERZO");
  assert.match(bloque, /relectura de la columna de importes: motor/, "se anuncia");
  assert.equal(/BANDERAS = new Set\(\[[^\]]*"columna/.test(fuenteDeLaFamilia()), false, "NO es una bandera de CLI: la declara el perfil");
});
