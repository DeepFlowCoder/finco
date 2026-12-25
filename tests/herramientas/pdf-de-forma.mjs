// pdf-de-forma — builds a PDF whose SHAPE is what a test needs (page count, page box, how much its images
// weigh) and whose content is nothing: an invented document, a few KB at most when the pages share one image.
// Used by the tests of the OCR lane's caps (`tope-ocr`), which have to feed real `pdfinfo` and `pdftoppm`
// documents that are small on disk and large on paper.
import { randomBytes } from "node:crypto";
import { deflateSync } from "node:zlib";

/**
 * @param {{paginas?: number, ancho?: number, alto?: number, imagen?: {w:number, h:number}|null}} [x]
 *   `imagen`: one gray image of w x h noise shared by every page (incompressible, so the render is heavy);
 *   null draws nothing. `cajaRecortada`: `{ancho, alto}` of a /CropBox smaller than the /MediaBox, which `pdfinfo`'s
 *   `size` line follows and `pdftoppm` does not.
 * @returns {Buffer}
 */
export function pdfDeForma({ paginas = 1, ancho = 612, alto = 792, imagen = null, cajaRecortada = null } = {}) {
  const contenido = Buffer.from(imagen ? `q ${ancho} 0 0 ${alto} 0 0 cm /Im0 Do Q\n` : "\n");
  const img = imagen ? deflateSync(randomBytes(imagen.w * imagen.h), { level: 1 }) : null;
  const objs = [
    "<</Type/Catalog/Pages 2 0 R>>",
    null,
    img
      ? Buffer.concat([Buffer.from(`<</Type/XObject/Subtype/Image/Width ${imagen.w}/Height ${imagen.h}/ColorSpace /DeviceGray/BitsPerComponent 8/Filter /FlateDecode/Length ${img.length}>>\nstream\n`), img, Buffer.from("\nendstream")])
      : "<<>>",
    Buffer.concat([Buffer.from(`<</Length ${contenido.length}>>\nstream\n`), contenido, Buffer.from("\nendstream")]),
    img ? "<</XObject <</Im0 3 0 R>>>>" : "<<>>",
  ];
  const hijos = [];
  for (let i = 0; i < paginas; i++) {
    hijos.push(`${objs.push(`<</Type/Page/Parent 2 0 R/MediaBox [0 0 ${ancho} ${alto}]${cajaRecortada ? `/CropBox [0 0 ${cajaRecortada.ancho} ${cajaRecortada.alto}]` : ""}/Resources 5 0 R/Contents 4 0 R>>`)} 0 R`);
  }
  objs[1] = `<</Type/Pages/Kids [${hijos.join(" ")}]/Count ${paginas}>>`;
  const partes = [Buffer.from("%PDF-1.4\n")];
  const offsets = [];
  let pos = partes[0].length;
  objs.forEach((c, i) => {
    const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.isBuffer(c) ? c : Buffer.from(c), Buffer.from("\nendobj\n")]);
    offsets.push(pos); partes.push(b); pos += b.length;
  });
  let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) xref += `${String(o).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${pos}\n%%EOF\n`;
  partes.push(Buffer.from(xref));
  return Buffer.concat(partes);
}
