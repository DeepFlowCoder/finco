// A PDF stream is untrusted input: a few KB of deflate can expand to more than any statement needs.
// The three places that inflate one (pdf-contenido, pdf-rayas, pdf-trazos) share the ceiling of
// `pdf-inflado.mjs` and refuse by name. Invented data: zero bytes, no document.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { inflarAcotado, MOTIVOS_DE_INFLADO } from "./pdf-inflado.mjs";
import { streamDesfiltrado } from "./pdf-contenido.mjs";
import { geometriaDeContenido } from "./pdf-rayas.mjs";
import { quitarTrazos } from "./pdf-trazos.mjs";
import { SIN_FORMA_DE_SIGNO } from "./glifo-de-signo.mjs";

const B = (s) => Buffer.from(s, "latin1");
// Zeros one byte past the ceiling, deflated: about 64 KB on the wire.
const TOPE_INFLADO_BYTES = 64 * 1024 * 1024; // the readers' documented limit, typed on purpose
const BOMBA = deflateSync(Buffer.alloc(TOPE_INFLADO_BYTES + 1), { level: 9 });
const JUSTA = deflateSync(Buffer.alloc(TOPE_INFLADO_BYTES), { level: 9 });

test("inflarAcotado: what fits under the ceiling inflates, one byte over is REFUSED by name, and so is what is not deflate", () => {
  assert.ok(BOMBA.length < 1024 * 1024, "the instrument: the bomb fits in one MB");
  assert.equal(inflarAcotado(JUSTA).datos.length, TOPE_INFLADO_BYTES);
  assert.deepEqual(inflarAcotado(BOMBA), { motivo: MOTIVOS_DE_INFLADO.EXCEDE_TOPE });
  assert.deepEqual(inflarAcotado(B("esto no es deflate")), { motivo: MOTIVOS_DE_INFLADO.NO_INFLA });
  assert.equal(MOTIVOS_DE_INFLADO.EXCEDE_TOPE, "inflado-excede-tope");
});

test("pdf-contenido · a /FlateDecode stream that would inflate past the ceiling comes out with a reason and no data", () => {
  const pdf = Buffer.concat([B(`1 0 obj << /Length ${BOMBA.length} /Filter /FlateDecode >>\nstream\n`), BOMBA, B("\nendstream endobj\n")]);
  const r = streamDesfiltrado(pdf, pdf.toString("latin1"), 0);
  assert.equal(r.datos, undefined);
  assert.equal(r.motivo, "inflado-excede-tope");
});

test("pdf-rayas · an inline /Fl stamp that would inflate past the ceiling is REFUSED with its reason, not read as a glyph", () => {
  const prog = Buffer.concat([B("q 4 0 0 4 0 0 cm BI /W 8 /H 8 /IM true /BPC 1 /F /Fl ID "), BOMBA, B("\nEI Q")]);
  const g = geometriaDeContenido(prog, { sellos: true });
  assert.equal(g.sellos.length, 1);
  assert.deepEqual([g.sellos[0].forma, g.sellos[0].motivo], [null, SIN_FORMA_DE_SIGNO.EXCEDE_TOPE]);
});

test("pdf-trazos · a content stream that would inflate past the ceiling is counted APART, stays as it was and does not blow up", () => {
  const partes = [
    B("%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n"),
    B("3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >> endobj\n"),
    B(`4 0 obj << /Length ${BOMBA.length} /Filter /FlateDecode >>\nstream\n`), BOMBA, B("\nendstream endobj\ntrailer << /Root 1 0 R /Size 5 >>\n%%EOF\n"),
  ];
  const pdf = Buffer.concat(partes);
  const r = quitarTrazos(pdf);
  assert.equal(r.excedenTope, 1);
  assert.equal(r.noInflables, 0);
  assert.equal(r.parchados, 0);
  assert.ok(r.pdf.equals(pdf), "the file stays byte for byte as it came in");
});
