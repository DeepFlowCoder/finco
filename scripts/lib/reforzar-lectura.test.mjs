// reforzar-lectura.test — fija los tres disparos cerrados y la adopción exacta del refuerzo.
//
// Las pruebas corren sobre fixtures 100% SINTÉTICOS que ya viven en el árbol:
//   · `estado-santander-credito-sintetico.xhtml`       — CUADRA (Σ detalle = declarado).
//   · `estado-santander-credito-mal-leido.xhtml`       — DESCUADRA `falta` por una fila.
//   · `estado-santander-credito-pie-importe-ilegible.xhtml` — NO VERIFICABLE por el pie.
// Ni un documento real, ni un monto real toca este archivo.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePaginas, PERFILES, parseImporteACentavos } from "./pdf-estado.mjs";
import { ladosDelSubChequeo } from "./movimientos-composicion.mjs";
import { cuadreDeLectura, disparoDeRefuerzoDetalle, estadoDeLectura, reforzarLecturaPorCuadre } from "./reforzar-lectura.mjs";

const FIX = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "tests", "fixtures", "pdf-estado");
const leer = (n) => readFileSync(join(FIX, n), "utf8");
const perfil = PERFILES["santander-crédito"];
const pags = (n) => parsePaginas(leer(n));

test("la lectura mal leída DESCUADRA y la buena CUADRA (premisa del refuerzo)", () => {
  const mal = cuadreDeLectura(pags("estado-santander-credito-mal-leido.xhtml"), perfil, "2026-01");
  const buena = cuadreDeLectura(pags("estado-santander-credito-sintetico.xhtml"), perfil, "2026-01");
  assert.equal(mal.verificable, true, "la mal leída SÍ forma totales: hay contra qué cuadrar");
  assert.equal(mal.ok, false, "la mal leída descuadra");
  assert.equal(buena.verificable, true);
  assert.equal(buena.ok, true, "la buena cuadra exacto");
});

test("el refuerzo se ADOPTA cuando la primera descuadra y la segunda cuadra, y la devuelta cuadra", () => {
  const mal = pags("estado-santander-credito-mal-leido.xhtml");
  const buena = pags("estado-santander-credito-sintetico.xhtml");
  const sel = reforzarLecturaPorCuadre({ paginas: mal, refuerzo: buena, perfil, periodo: "2026-01" });
  assert.equal(sel.aplicado, true);
  assert.equal(sel.motivo, null);
  assert.equal(sel.paginas, buena, "se adopta la lectura ENTERA, jamás una banda mezclada");
  assert.equal(cuadreDeLectura(sel.paginas, perfil, "2026-01").ok, true, "la lectura devuelta cuadra");
});

test("una lectura que YA cuadra NO se toca", () => {
  const buena = pags("estado-santander-credito-sintetico.xhtml");
  const mal = pags("estado-santander-credito-mal-leido.xhtml");
  const sel = reforzarLecturaPorCuadre({ paginas: buena, refuerzo: mal, perfil, periodo: "2026-01" });
  assert.equal(sel.aplicado, false);
  assert.equal(sel.motivo, "primera-ya-cuadra");
  assert.equal(sel.paginas, buena, "se conserva la primera");
});

test("un refuerzo que TAMBIÉN descuadra NO se adopta", () => {
  const mal = pags("estado-santander-credito-mal-leido.xhtml");
  const sel = reforzarLecturaPorCuadre({ paginas: mal, refuerzo: mal, perfil, periodo: "2026-01" });
  assert.equal(sel.aplicado, false);
  assert.equal(sel.motivo, "refuerzo-descuadra");
  assert.equal(sel.paginas, mal, "un descuadre cambiado por OTRO descuadre es la mentira de siempre");
});

test("un refuerzo SIN totales NO se adopta", () => {
  const mal = pags("estado-santander-credito-mal-leido.xhtml");
  const ilegible = pags("estado-santander-credito-pie-importe-ilegible.xhtml");
  const sel = reforzarLecturaPorCuadre({ paginas: mal, refuerzo: ilegible, perfil, periodo: "2026-01" });
  assert.equal(sel.aplicado, false);
  assert.equal(sel.motivo, "refuerzo-no-verificable");
  assert.equal(sel.paginas, mal);
});

test("totales NO verificables sí disparan; una segunda completa que cierra se adopta", () => {
  const ilegible = pags("estado-santander-credito-pie-importe-ilegible.xhtml");
  const buena = pags("estado-santander-credito-sintetico.xhtml");
  const sel = reforzarLecturaPorCuadre({ paginas: ilegible, refuerzo: buena, perfil, periodo: "2026-01" });
  assert.equal(sel.aplicado, true);
  assert.equal(sel.disparo, "totales-no-verificables");
  assert.equal(sel.paginas, buena);
});

test("una primera sin movimientos dispara y conserva el refuerzo completo", () => {
  const buena = pags("estado-santander-credito-sintetico.xhtml");
  const estado = estadoDeLectura(buena, perfil, "2026-01");
  const bandas = estado.extraccion.filas.map((f) => ({ pagina: f.pagina, y0: f.y0, y1: f.y1 }));
  const sinMovimientos = buena.map((pg) => ({
    ...pg,
    palabras: pg.palabras.filter((w) => !bandas.some((b) => b.pagina === pg.numero && w.y >= b.y0 && w.y <= b.y1)),
  }));
  const sel = reforzarLecturaPorCuadre({ paginas: sinMovimientos, refuerzo: buena, perfil, periodo: "2026-01" });
  assert.equal(sel.aplicado, true);
  assert.equal(sel.disparo, "sin-movimientos");
  assert.equal(sel.paginas, buena, "se adopta la página completa, no bandas de dos motores");
});

test("fixture sintética: la primera pierde UNA fila y la segunda la recupera", () => {
  const buena = pags("estado-santander-credito-sintetico.xhtml");
  const estado = estadoDeLectura(buena, perfil, "2026-01");
  const perdida = estado.extraccion.filas[1];
  const incompleta = buena.map((pg) => ({
    ...pg,
    palabras: pg.palabras.filter((w) => pg.numero !== perdida.pagina || w.y < perdida.y0 || w.y > perdida.y1),
  }));
  const sel = reforzarLecturaPorCuadre({ paginas: incompleta, refuerzo: buena, perfil, periodo: "2026-01" });
  assert.equal(estadoDeLectura(incompleta, perfil, "2026-01").disparo, "descuadre");
  assert.equal(sel.aplicado, true);
  assert.equal(estadoDeLectura(sel.paginas, perfil, "2026-01").extraccion.filas.length,
    estado.extraccion.filas.length, "la segunda lectura recuperó la fila omitida");
});

test("cuadre neto exacto NO basta: el refuerzo debe cerrar los DOS lados", () => {
  const primera = pags("estado-santander-credito-mal-leido.xhtml");
  const candidata = structuredClone(pags("estado-santander-credito-sintetico.xhtml"));
  const base = estadoDeLectura(candidata, perfil, "2026-01");
  const filas = [
    base.extraccion.filas.find((f) => f.monto_centavos < 0),
    base.extraccion.filas.find((f) => f.monto_centavos > 0),
  ];
  for (const fila of filas) {
    const pg = candidata.find((p) => p.numero === fila.pagina);
    const palabras = pg.palabras.filter((w) => w.y >= fila.y0 && w.y <= fila.y1);
    const importe = [...palabras].reverse().find((w) => parseImporteACentavos(w.texto) != null);
    const reducido = Math.abs(parseImporteACentavos(importe.texto)) - 100;
    importe.texto = `${Math.trunc(reducido / 100).toLocaleString("en-US")}.${String(reducido % 100).padStart(2, "0")}`;
  }
  const segunda = estadoDeLectura(candidata, perfil, "2026-01");
  assert.equal(segunda.verificacion.ok, true, "control: el NETO cierra exacto");
  assert.equal(ladosDelSubChequeo(segunda.composicion).ok, false, "control: ambos lados siguen abiertos");
  const sel = reforzarLecturaPorCuadre({ paginas: primera, refuerzo: candidata, perfil, periodo: "2026-01" });
  assert.equal(sel.aplicado, false);
  assert.equal(sel.motivo, "composicion-no-cuadra-por-lados");
  assert.equal(sel.paginas, primera, "se conserva el rechazo original");
});

// ─── SPEC-F2§B11-refuerzo / recibo 0215 — el refuerzo NO PUEDE TOCAR UN MES QUE CUADRA ───────
// Esta es LA garantía de no-regresión del refuerzo, y va escrita como test y no como comentario.
// Cablear un segundo motor a un perfil con 55 estados ya ingeridos sólo es defendible si el
// mecanismo es estructuralmente incapaz de cambiar un mes que hoy entra bien. MEDIDO sobre los 16
// estados reales de `santander-débito`: 11 disparos, 4 adopciones, **0 adopciones sobre un mes que
// ya cuadraba** — los que cuadran NO DISPARAN SIQUIERA. Acá se fija esa mitad con fixtures
// sintéticas, que es la que puede volver a romperse en el código.
test("§REF-NR — un mes que CUADRA no dispara el refuerzo, así que el refuerzo no puede cambiarlo", () => {
  const perfil = PERFILES["santander-débito"];
  const pgs = parsePaginas(readFileSync(join(FIX, "estado-santander-debito-sintetico.xhtml"), "utf8"));
  const est = estadoDeLectura(pgs, perfil, "2026-01");
  assert.equal(est.extraccion.ok, true);
  assert.equal(est.verificacion.ok, true, "la fixture sana CUADRA (si no, el test de abajo es vacuo)");
  assert.equal(disparoDeRefuerzoDetalle({ extraccion: est.extraccion, verificacion: est.verificacion }), null,
    "sobre un mes que cuadra el refuerzo NI SE EVALÚA");
  // Y el control que lo vuelve no-vacuo: el MISMO documento con el cuadre roto SÍ dispara.
  const roto = { ...est.verificacion, ok: false, direccion: "sobra" };
  assert.equal(disparoDeRefuerzoDetalle({ extraccion: est.extraccion, verificacion: roto }), "descuadre");
});

test("§REF-NR — el refuerzo de `santander-débito` lee a dpi DEFAULT, y eso es parte de la declaración", () => {
  // No es un olvido: a 600 el bloque de este perfil NO se forma (medido sobre el documento real) y
  // la compuerta misma lo rechaza con `refuerzo-no-verificable`. La ausencia de `dpi` ES la medición.
  assert.deepEqual(PERFILES["santander-débito"].refuerzoDetalleOcr, { motor: "vision" });
  assert.ok(!("dpi" in PERFILES["santander-débito"].refuerzoDetalleOcr),
    "sin dpi declarado ⇒ el default del rasterizador");
  // Y el de crédito conserva el suyo: la lista es cerrada y cada miembro trae su propia medición.
  assert.deepEqual(PERFILES["santander-crédito"].refuerzoDetalleOcr, { motor: "vision", dpi: 600 });
});
