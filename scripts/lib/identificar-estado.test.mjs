import { test } from "node:test";
import assert from "node:assert/strict";
import { identificarEstado, periodoDelEstado } from "./identificar-estado.mjs";

test("0428: contenido de texto y OCR comparten banco, producto y mes", () => {
  const r = identificarEstado({ nombre: "descarga.pdf", texto: "Banco Santander Mexico\nLikeU\nFecha de corte: 19 de noviembre de 2026", imagen: true });
  assert.equal(r.destino, "santander/likeu");
  assert.equal(r.periodo, "2026-11");
  assert.equal(r.nombre, "2026-11.pdf");
  assert.equal(r.requiere_ocr, true);
});

test("0428: contexto completa ausencia, pero nunca contradicciones ni ambigüedades", () => {
  const base = { nombre: "2026-11.pdf", cuenta: "santander/likeu", imagen: true };
  assert.equal(identificarEstado({ ...base, texto: "" }).destino, base.cuenta);
  assert.equal(identificarEstado({ ...base, texto: "Banco Santander Mexico" }).destino, base.cuenta);
  for (const texto of ["BBVA Mexico", "Banco Santander Mexico Fiesta Rewards", "Banco Santander Mexico BBVA Mexico"]) {
    assert.equal(identificarEstado({ ...base, texto }).ok, false);
  }
  assert.equal(identificarEstado({ ...base, nombre: "captacion-noviembre2026.pdf", texto: "" }).ok, false);
  assert.equal(identificarEstado({ nombre: "2026-11.pdf", texto: "Banco Santander Mexico", imagen: true }).ok, false, "banco sin producto no elige entre varias tarjetas");
});

test("0428: el mes sólo sale de una etiqueta del estado, nunca de pago o promoción", () => {
  assert.equal(periodoDelEstado("Fecha de corte: 19/11/2026\nFecha limite de pago: 09/12/2026"), "2026-11");
  assert.equal(periodoDelEstado("Periodo: del 20/10/2026 al 19/11/2026"), "2026-11");
  assert.equal(periodoDelEstado("Periodo: del 20 de octubre de 2026 al 19 de noviembre de 2026"), "2026-11");
  assert.equal(periodoDelEstado("Fecha de corte: 19-NOV-2026"), "2026-11");
  assert.equal(periodoDelEstado("Fecha de corte: 31/11/2026"), null);
  assert.equal(periodoDelEstado("Fecha de corte: noviembre 2026 diciembre 2026"), null);
  assert.equal(periodoDelEstado("Mes del estado: noviembre 2026"), "2026-11");
  assert.equal(periodoDelEstado("Paga antes de noviembre 2026"), null);
  assert.equal(periodoDelEstado("Fecha de corte: 19/11/2026\nMes del estado: diciembre 2026"), null);
  assert.equal(identificarEstado({ nombre: "2026-10.pdf", texto: "Banco Santander Mexico Likeu\nMes del estado: noviembre 2026", imagen: true }).motivo, "mes-contradictorio");
});
