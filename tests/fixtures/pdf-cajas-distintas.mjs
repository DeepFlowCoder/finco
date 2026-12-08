// Fixture sintética: una página vacía cuyas cajas difieren. Cero datos financieros.
export function pdfConCajasDistintas() {
  const objetos = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /CropBox [30 100 582 742] /Contents 4 0 R >>",
    "<< /Length 0 >>\nstream\n\nendstream",
  ];
  const partes = [Buffer.from("%PDF-1.4\n", "latin1")];
  const offsets = [0];
  let cursor = partes[0].length;
  objetos.forEach((obj, i) => {
    offsets.push(cursor);
    const parte = Buffer.from(`${i + 1} 0 obj\n${obj}\nendobj\n`, "latin1");
    partes.push(parte);
    cursor += parte.length;
  });
  const xref = cursor;
  const filas = offsets.slice(1).map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("");
  partes.push(Buffer.from(
    `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${filas}` +
    `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`,
    "latin1",
  ));
  return Buffer.concat(partes);
}
