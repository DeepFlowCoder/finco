// The OCR caps as the person meets them, from the task's intent: a refused PDF must come out of `ingesta-pdf --ocr`
// with a named reason, and the inbox must show words for that reason (not the generic «no pudimos leerlo bien»).
// Real CLI, real pdfinfo, invented PDFs; nothing is rendered because the caps refuse first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { acuseDeIngesta } from "./acuse-ingesta.mjs";
import { porQueNoSePudo } from "./nombres-del-hogar.mjs";
import { TOPES_OCR } from "./tope-ocr.mjs";
import { binarioPresente } from "./extraer-paginas.mjs";
import { pdfDeForma } from "../../tests/herramientas/pdf-de-forma.mjs";

const RAIZ = fileURLToPath(new URL("../..", import.meta.url));
const hay = ["pdfinfo", "pdftoppm", "tesseract"].every((b) => binarioPresente(b));

function leer(pdf, extra = []) {
  const dir = mkdtempSync(join(tmpdir(), "fc-ingesta-topes-"));
  try {
    const archivo = join(dir, "estado.pdf");
    writeFileSync(archivo, pdf);
    const r = spawnSync(process.execPath, [join(RAIZ, "scripts", "ingesta-pdf.mjs"), "--file", archivo, "--institucion", "bbva", "--perfil", "bbva",
      "--periodo", "2026-01", "--ocr", "--dry-run", "--montos", ...extra], {
      encoding: "utf8", cwd: RAIZ,
      env: { ...process.env, TMPDIR: dir, FC_CANDADOS_RAIZ: join(dir, "candados"), FC_REGISTRO_ESCRITURA: join(dir, "registro.log") },
    });
    return { codigo: r.status, acuse: acuseDeIngesta(`${r.stdout}${r.stderr}`, r.status) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const casos = [
  ["ocr-demasiadas-paginas", () => pdfDeForma({ paginas: TOPES_OCR.paginas + 1, ancho: 72, alto: 72 }), []],
  ["ocr-pagina-demasiado-grande", () => pdfDeForma({ ancho: 5000, alto: 5000 }), []],
  ["ocr-dpi-excesivo", () => pdfDeForma({}), ["--dpi", String(TOPES_OCR.dpiMax + 1)]],
];
for (const [motivo, pdf, extra] of casos) {
  test(`${motivo}: the load is refused with that reason and the inbox has its own words`, { skip: hay ? false : "needs poppler and tesseract" }, () => {
    const r = leer(pdf(), extra);
    assert.equal(r.codigo, 1);
    assert.equal(r.acuse.ok, false);
    assert.equal(r.acuse.motivo, motivo);
    assert.notDeepEqual(porQueNoSePudo(motivo), porQueNoSePudo("motivo-que-la-tabla-no-conoce"));
  });
}

test("every refusal the caps can name has words in the inbox", () => {
  const generico = porQueNoSePudo("motivo-que-la-tabla-no-conoce");
  for (const codigo of ["ocr-demasiadas-paginas", "ocr-pagina-demasiado-grande", "ocr-dpi-excesivo", "ocr-demasiado-disco", "ocr-sin-medidas"]) assert.notDeepEqual(porQueNoSePudo(codigo), generico, codigo);
});
