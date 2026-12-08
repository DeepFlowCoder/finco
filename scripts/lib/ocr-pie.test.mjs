import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePaginas, extraerTotales, PERFILES } from "./pdf-estado.mjs";
import { reforzarLecturaPorPie } from "./ocr-pie.mjs";

const FIXTURE = new URL("../../tests/fixtures/pdf-estado/estado-santander-credito-sintetico.xhtml", import.meta.url);
const perfil = PERFILES["santander-crédito"];

function paginasConImporteDeCargos(texto, { moverY = 0 } = {}) {
  const paginas = parsePaginas(readFileSync(FIXTURE, "utf8"));
  return paginas.map((pg) => ({
    ...pg,
    palabras: pg.palabras.map((w) => w.texto === "3,800.00"
      ? { ...w, texto, y: w.y + moverY, y2: w.y2 + moverY }
      : w),
  }));
}

test("5→S en el importe del pie: el parser no adivina y un refuerzo legible gana", () => {
  const primera = paginasConImporteDeCargos("3,S00.00");
  const refuerzo = paginasConImporteDeCargos("3,500.00");

  assert.equal(extraerTotales(primera, perfil).motivo, "importe-del-pie-ilegible",
    "el rechazo deliberado sigue intacto: S no se convierte en un dígito");

  const r = reforzarLecturaPorPie({ paginas: primera, refuerzo, perfil });
  assert.equal(r.aplicado, true);
  assert.equal(r.motivo, "pie-legible-en-refuerzo");
  assert.equal(extraerTotales(r.paginas, perfil).verificable, true,
    "el mismo localizador del pie, no un parser alterno, sanciona la segunda lectura");
});

test("importe numérico fuera de la fila del rótulo: la asociación falla y el refuerzo la recupera", () => {
  const segmentada = paginasConImporteDeCargos("3,500.00", { moverY: 8 });
  const refuerzo = paginasConImporteDeCargos("3,500.00");

  assert.equal(extraerTotales(segmentada, perfil).motivo, "importe-del-pie-ilegible",
    "importeTrasEtiqueta sólo busca dentro de la fila agrupada de la etiqueta");
  const r = reforzarLecturaPorPie({ paginas: segmentada, refuerzo, perfil });
  assert.equal(r.aplicado, true);
  assert.equal(extraerTotales(r.paginas, perfil).verificable, true);
});

test("un segundo OCR que también ve una letra no habilita nada", () => {
  const primera = paginasConImporteDeCargos("3,S00.00");
  const refuerzo = paginasConImporteDeCargos("3,B00.00");
  const r = reforzarLecturaPorPie({ paginas: primera, refuerzo, perfil });

  assert.equal(r.aplicado, false);
  assert.equal(r.motivo, "refuerzo-sin-pie-usable");
  assert.strictEqual(r.paginas, primera, "ante dos lecturas ilegibles manda el rechazo original");
});

test("un pie ya legible no se vuelve a decidir con otra lectura", () => {
  const primera = paginasConImporteDeCargos("3,500.00");
  const distinta = paginasConImporteDeCargos("3,600.00");
  const r = reforzarLecturaPorPie({ paginas: primera, refuerzo: distinta, perfil });

  assert.equal(r.aplicado, false);
  assert.equal(r.motivo, "pie-no-ilegible");
  assert.strictEqual(r.paginas, primera, "el refuerzo sólo ocupa el hueco exacto que lo pidió");
});
