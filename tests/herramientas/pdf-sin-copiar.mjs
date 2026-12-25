// An invented one-page PDF with 40-bit RC4 encryption (empty user password) whose permissions forbid copying
// text: pdftohtml refuses it unless told `-nodrm`; pdftotext, pdftoppm and pdfinfo read it as they are.
import { createHash } from "node:crypto";

const RELLENO = Buffer.from("28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A", "hex");
const PERMISOS = -3904; // print allowed, copy denied
const md5 = (...partes) => createHash("md5").update(Buffer.concat(partes)).digest();

function rc4(clave, datos) {
  const s = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) { j = (j + s[i] + clave[i % clave.length]) & 255; [s[i], s[j]] = [s[j], s[i]]; }
  const salida = Buffer.alloc(datos.length);
  for (let n = 0, i = 0, j = 0; n < datos.length; n++) {
    i = (i + 1) & 255; j = (j + s[i]) & 255; [s[i], s[j]] = [s[j], s[i]];
    salida[n] = datos[n] ^ s[(s[i] + s[j]) & 255];
  }
  return salida;
}

export function pdfSinPermisoDeCopiar(texto = "Invented statement line", { invisible = false } = {}) {
  const id = Buffer.from("00112233445566778899aabbccddeeff", "hex");
  const p = Buffer.alloc(4); p.writeInt32LE(PERMISOS);
  const o = rc4(md5(RELLENO).subarray(0, 5), RELLENO);
  const clave = md5(RELLENO, o, p, id).subarray(0, 5);
  const u = rc4(clave, RELLENO);
  const contenido = Buffer.from(`BT /F1 12 Tf ${invisible ? "3 Tr " : ""}72 700 Td (${texto}) Tj ET`, "latin1");
  const claveDe = (n) => md5(clave, Buffer.from([n & 255, (n >> 8) & 255, (n >> 16) & 255, 0, 0])).subarray(0, 10);
  const cifrado = rc4(claveDe(4), contenido);
  const hex = (b) => `<${b.toString("hex")}>`;
  const objetos = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    null,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Filter /Standard /V 1 /R 2 /O ${hex(o)} /U ${hex(u)} /P ${PERMISOS} >>`,
  ];
  let cuerpo = Buffer.from("%PDF-1.4\n", "latin1");
  const posiciones = [];
  objetos.forEach((o_, i) => {
    posiciones.push(cuerpo.length);
    const num = i + 1;
    const tramo = o_ === null
      ? Buffer.concat([Buffer.from(`${num} 0 obj\n<< /Length ${cifrado.length} >>\nstream\n`), cifrado, Buffer.from("\nendstream\nendobj\n")])
      : Buffer.from(`${num} 0 obj\n${o_}\nendobj\n`, "latin1");
    cuerpo = Buffer.concat([cuerpo, tramo]);
  });
  const xref = cuerpo.length;
  let tabla = `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  for (const pos of posiciones) tabla += `${String(pos).padStart(10, "0")} 00000 n \n`;
  tabla += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R /Encrypt 6 0 R /ID [${hex(id)} ${hex(id)}] >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.concat([cuerpo, Buffer.from(tabla, "latin1")]);
}
