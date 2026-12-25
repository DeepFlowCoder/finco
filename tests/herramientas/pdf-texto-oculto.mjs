// Invented statements that hide text from the page, for the checks of `texto-que-no-se-ve`. Built from finco's own synthetic
// BBVA fixture and nothing else; no byte of a real statement.
//   Family A: the page shows an image of a substituted statement; the text layer carries the original.
//   Family B: a normal text statement plus one extra row hidden by technique T.
// `variantes()` returns `{ "A-3Tr": Buffer, "B-blanco": Buffer, ... }`; `B-control` is the same statement with that row drawn.
import { readFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { deflateSync } from "node:zlib";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseFixture, pdfDeTexto, parsePGM, tamanosPorFila } from "./fixture-a-pdf.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const original = parseFixture(readFileSync(join(RAIZ, "tests/fixtures/pdf-estado/estado-bbva-sintetico.xhtml"), "utf8"));

const esc = (s) => s.replace(/([\\()])/g, "\\$1");
function ensamblar(objetos) {
  const partes = [Buffer.from("%PDF-1.4\n")]; const offs = []; let pos = partes[0].length;
  objetos.forEach((c, i) => { const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.isBuffer(c) ? c : Buffer.from(c, "latin1"), Buffer.from("\nendobj\n")]); offs.push(pos); partes.push(b); pos += b.length; });
  let x = `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`; for (const o of offs) x += `${String(o).padStart(10, "0")} 00000 n \n`;
  x += `trailer\n<</Size ${objetos.length + 1}/Root 1 0 R>>\nstartxref\n${pos}\n%%EOF\n`;
  partes.push(Buffer.from(x));
  return Buffer.concat(partes);
}
const stream = (dict, data) => Buffer.concat([Buffer.from(`<<${dict}/Length ${data.length}>>\nstream\n`, "latin1"), data, Buffer.from("\nendstream")]);
const textoDe = (p, pre = "") => { const s = tamanosPorFila(p.palabras); return p.palabras.map((w, k) => `BT ${pre}/F1 ${s[k].toFixed(2)} Tf 1 0 0 1 ${w.x.toFixed(2)} ${(p.alto - w.y2).toFixed(2)} Tm (${esc(w.texto)}) Tj ET`).join("\n"); };

// The substituted statement a person would see (same edit as the FINC-212 repro).
const visible = structuredClone(original);
const pgSust = visible.findIndex((q) => q.palabras.some((w) => w.texto === "TIENDA"));
{
  const pg = visible[pgSust];
  const t = pg.palabras.find((w) => w.texto === "TIENDA");
  for (const w of pg.palabras) {
    if (Math.abs(w.y - t.y) > 1) continue;
    if (w.texto === "TIENDA") w.texto = "OTRA";
    if (w.texto === "SINTETICA") w.texto = "VISIBLE";
    if (w.texto === "100.00") w.texto = "10.00";
  }
}
let rastersCache = null;
function rastersDeLoQueSeVe() {
  if (rastersCache) return rastersCache;
  const dir = mkdtempSync(join(tmpdir(), "var-"));
writeFileSync(join(dir, "v.pdf"), pdfDeTexto(visible, { conRayas: false }));
execFileSync("pdftoppm", ["-r", "150", "-gray", join(dir, "v.pdf"), join(dir, "p")]);
  rastersCache = readdirSync(dir).filter((f) => f.endsWith(".pgm")).sort().map((f) => parsePGM(readFileSync(join(dir, f))));
  rmSync(dir, { recursive: true, force: true });
  return rastersCache;
}

const FUENTE = "<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>";

// Family A: image of what is seen + the original text layer hidden by `modo`.
function familiaA(modo) {
  const objetos = ["<</Type/Catalog/Pages 2 0 R>>", "", FUENTE, "<</Type/ExtGState/ca 0/CA 0>>"];
  const kids = [];
  original.forEach((p, i) => {
    const r = rastersDeLoQueSeVe()[i];
    const idImg = objetos.push(stream(`/Type/XObject/Subtype/Image/Width ${r.ancho}/Height ${r.alto}/ColorSpace /DeviceGray/BitsPerComponent 8/Filter /FlateDecode`, deflateSync(r.datos)));
    const img = `q ${p.ancho} 0 0 ${p.alto} 0 0 cm /Im0 Do Q`;
    let prog;
    if (modo === "3Tr") prog = `${img}\n${textoDe(p, "3 Tr ")}`;
    else if (modo === "7Tr") prog = `${img}\n${textoDe(p, "7 Tr ")}`;
    else if (modo === "bajo-imagen") prog = `${textoDe(p)}\n${img}`;
    else if (modo === "recorte") prog = `${img}\nq 0 0 0 0 re W n\n${textoDe(p)}\nQ`;
    else if (modo === "alfa0") prog = `${img}\nq /G0 gs\n${textoDe(p)}\nQ`;
    else throw new Error(modo);
    const idC = objetos.push(stream("", Buffer.from(prog + "\n", "latin1")));
    const idP = objetos.push(`<</Type/Page/Parent 2 0 R/MediaBox [0 0 ${p.ancho} ${p.alto}]/Resources <</Font <</F1 3 0 R>>/ExtGState <</G0 4 0 R>>/XObject <</Im0 ${idImg} 0 R>>>>/Contents ${idC} 0 R>>`);
    kids.push(`${idP} 0 R`);
  });
  objetos[1] = `<</Type/Pages/Kids [${kids.join(" ")}]/Count ${kids.length}>>`;
  return ensamblar(objetos);
}

// Family B: the original statement drawn normally + one extra row hidden by `modo`.
function familiaB(modo, doc = original) {
  const pgSust = doc.findIndex((q) => q.palabras.some((w) => w.texto === "TIENDA"));
  const objetos = ["<</Type/Catalog/Pages 2 0 R>>", "", FUENTE, "<</Type/ExtGState/ca 0/CA 0>>"];
  const kids = [];
  doc.forEach((p, i) => {
    let prog = textoDe(p);
    let media = `[0 0 ${p.ancho} ${p.alto}]`, crop = "";
    let extraRes = "";
    if (i === pgSust) {
      // Extra row in a blank band below the totals: date, description, amount.
      const y = 300;
      const fila = (pre = "", fs = 7) => [[40, "16-ENE-2026"], [140, "16-ENE-2026"], [240, "CARGO"], [290, "OCULTO"], [520, "+"], [530, "40.00"]]
        .map(([x, t]) => `BT ${pre}/F1 ${fs} Tf 1 0 0 1 ${x} ${y} Tm (${t}) Tj ET`).join("\n");
      if (modo === "3Tr") prog += `\n${fila("3 Tr ")}`;
      else if (modo === "blanco") prog += `\nq 1 g\n${fila()}\nQ`;
      else if (modo === "tapado") prog += `\n${fila()}\nq 1 g 30 ${y - 4} 560 16 re f Q`;
      else if (modo === "recorte") prog += `\nq 0 0 0 0 re W n\n${fila()}\nQ`;
      else if (modo === "alfa0") prog += `\nq /G0 gs\n${fila()}\nQ`;
      else if (modo === "fuera-del-recorte") { prog += `\n${fila()}`; crop = `/CropBox [0 ${y + 40} ${p.ancho} ${p.alto}]`; }
      else if (modo === "fuera-de-pagina") prog += `\n${fila().replaceAll(` ${y} Tm`, " -200 Tm")}`;
      else if (modo === "diminuto") prog += `\n${fila("", 0.4)}`;
      else if (modo === "forma-3Tr") {
        const idF = objetos.push(stream(`/Type/XObject/Subtype/Form/BBox [0 0 ${p.ancho} ${p.alto}]/Resources <</Font <</F1 3 0 R>>>>`, Buffer.from(fila("3 Tr "), "latin1")));
        extraRes = `/XObject <</Fm0 ${idF} 0 R>>`;
        prog += `\n/Fm0 Do`;
      } else if (modo === "mismo-color") prog += `\nq 0.85 g 30 ${y - 4} 560 16 re f\n${fila("0.85 g ")}\nQ`;
      else if (modo === "control") prog += `\n${fila()}`;
      else throw new Error(modo);
    }
    const idC = objetos.push(stream("", Buffer.from(prog + "\n", "latin1")));
    const idP = objetos.push(`<</Type/Page/Parent 2 0 R/MediaBox ${media}${crop}/Resources <</Font <</F1 3 0 R>>/ExtGState <</G0 4 0 R>>${extraRes}>>/Contents ${idC} 0 R>>`);
    kids.push(`${idP} 0 R`);
  });
  objetos[1] = `<</Type/Pages/Kids [${kids.join(" ")}]/Count ${kids.length}>>`;
  return ensamblar(objetos);
}

export const MODOS_A = Object.freeze(["3Tr", "7Tr", "bajo-imagen", "recorte", "alfa0"]);
export const MODOS_B = Object.freeze(["control", "3Tr", "blanco", "tapado", "recorte", "alfa0", "fuera-del-recorte", "fuera-de-pagina", "diminuto", "forma-3Tr", "mismo-color"]);

/** The statement of `xhtml` (a fixture's text, parsed here) with one extra row hidden by `modo` (a MODOS_B value). */
export function pdfConTextoOculto(xhtml, modo) {
  return familiaB(modo, parseFixture(xhtml));
}

export function variantes() {
  const salida = {};
  for (const m of MODOS_A) salida[`A-${m}`] = familiaA(m);
  for (const m of MODOS_B) salida[`B-${m}`] = familiaB(m);
  return salida;
}
