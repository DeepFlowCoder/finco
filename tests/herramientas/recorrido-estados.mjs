// recorrido-estados — the invented PDF statements of the household journey, one per profile `perfiles.json`
// announces. Each is a synthetic fixture of `tests/fixtures/pdf-estado/` turned into a real PDF by `fixture-a-pdf.mjs`,
// with the bank's name written at the top so the app recognises it by content, as it does a real statement.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseFixture, pdfDeTexto } from "./fixture-a-pdf.mjs";

const FIX = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "pdf-estado");
const FIXTURE_A_PDF = join(dirname(fileURLToPath(import.meta.url)), "fixture-a-pdf.mjs");
const PAGINA = /<page width="612.000000" height="792.000000">/;

/** The words a bank prints at the top of its statement; the classifier reads them, never the file name. */
const conMarca = (xhtml, texto) => xhtml.replace(PAGINA, (m) => `${m}
    ${texto.split(" ").map((p, i) => `<word xMin="${24 + i * 40}.000000" yMin="40.000000" xMax="${58 + i * 40}.000000" yMax="49.000000">${p}</word>`).join("\n    ")}`);

export const leerFixture = (nombre) => readFileSync(join(FIX, nombre), "utf8");
export const aPdf = (xhtml) => Buffer.from(pdfDeTexto(parseFixture(xhtml)));

/** The words each bank prints that `clasificar-estado.mjs` reads to tell it from the others. */
export const MARCAS = { bbva: "BBVA Mexico", hsbc: "HSBC Mexico", "santander-credito": "Banco Santander likeu", "santander-debito": "Banco Santander cuenta corriente" };

/** A synthetic fixture of `tests/fixtures/pdf-estado/` as a PDF carrying its bank's mark. */
export const estadoDeFixture = (fixture, marca) => aPdf(conMarca(leerFixture(fixture), marca));

const palabra = (x, y, texto) => `<word xMin="${x}.000000" yMin="${y}.000000" xMax="${x + texto.length * 5}.000000" yMax="${y + 9}.000000">${texto}</word>`;
/** Words laid left to right from `x0`, each one as wide as the PDF generator draws it plus a gap. */
const corrida = (x0, y, textos) => { let x = x0; return textos.map((t) => { const w = palabra(x, y, t); x += t.length * 5 + 8; return w; }).join("\n    "); };
const fila = (y, partes) => partes.map(([x, t]) => palabra(x, y, t)).join("\n    ");

/**
 * An American Express statement in the shape its reader documents (`scripts/lib/pdf-estado/amex.mjs`): the brand and the
 * printed card number on page one; a HORIZONTAL summary table (a header of two rows and a row of five amounts: previous
 * balance, credits, new charges, payment to avoid interest, minimum payment); then dated rows of
 * `day · description · amount`, a payment marked «PAGO RECIBIDO GRACIAS». Figures are invented and close the identity
 * previous − credits + charges = payment to avoid interest. `centavosDeMas` makes the printed charges total differ from
 * the rows by that many cents, which is how a statement «casi cuadra»; `anterior` lets a later month open on the
 * balance an earlier one closed. `anteriorIlegible` moves the section title onto the row above the header, where the
 * reader loses the previous balance, so the explainable verdict cannot type a difference.
 */
export function estadoAmex({ dia = "16", tarjeta = "3711-111111-11111", centavosDeMas = 0, anterior = 500000, anteriorIlegible = false } = {}) {
  const importe = (c) => (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2 });
  const compras = [["UNO", 80000], ["DOS", 45050]];
  const cargosImpresos = compras.reduce((a, [, c]) => a + c, 0) + centavosDeMas;
  const pagos = 200000;
  const cierre = anterior - pagos + cargosImpresos;
  const detalle = [
    ...compras.map(([n, c], i) => [dia.padStart(2, "0"), ["TIENDA", "SINTETICA", n], importe(c), 200 + i * 14]),
    ["09", ["PAGO", "RECIBIDO", "GRACIAS"], importe(pagos), 200 + compras.length * 14],
  ];
  // The reader joins the header row that matches `/saldo anterior creditos cargos/` with the ONE row above it, and labels
  // each amount with the header words within 40 points of it. So the row above carries only the first half of the two
  // long labels, and the section title sits two rows up: directly above (`anteriorIlegible`), it joins «saldo anterior»
  // and loses the previous balance.
  const cuerpo = [
    // One token each: the classifier reads these lines as plain text, and `pdftotext` would split a drawn run into blocks.
    palabra(40, 40, "American Express Company Mexico"),
    palabra(40, 60, `Numero de Tarjeta: ${tarjeta}`),
    corrida(40, anteriorIlegible ? 100 : 80, ["Resumen", "del", "periodo"]),
    [corrida(370, 100, ["Pago", "para", "no"]), corrida(580, 100, ["Pago"])].join("\n    "),
    [corrida(40, 110, ["Saldo", "anterior"]), corrida(160, 110, ["Creditos"]), corrida(280, 110, ["Cargos"]), corrida(380, 110, ["generar", "intereses"]), corrida(580, 110, ["minimo"])].join("\n    "),
    fila(125, [[40, importe(anterior)], [160, importe(pagos)], [280, importe(cargosImpresos)], [400, importe(cierre)], [580, importe(40000)]]),
    ...detalle.map(([d, desc, imp, y]) => corrida(40, y, [d, ...desc, imp])),
  ].join("\n    ");
  return aPdf(`<?xml version="1.0" encoding="UTF-8"?>
<html><body>
  <page width="720.000000" height="792.000000">
    ${cuerpo}
  </page>
</body></html>`);
}

/**
 * A synthetic fixture as an IMAGE-ONLY PDF (no text layer), made by `fixture-a-pdf.mjs --imagen`: `pdftotext` reads nothing
 * from it, so the only way into the ledger is the OCR lane. Needs `pdftoppm` (poppler) on the PATH of the caller.
 */
export function estadoDeImagen(fixture) {
  const dir = mkdtempSync(join(tmpdir(), "recorrido-imagen-"));
  try {
    const salida = join(dir, "imagen.pdf");
    const r = spawnSync(process.execPath, [FIXTURE_A_PDF, join(FIX, fixture), salida, "--imagen"], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`fixture-a-pdf --imagen salió con ${r.status}: ${r.stderr}`);
    return readFileSync(salida);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
