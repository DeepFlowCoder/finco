// Tests del adaptador OCR. TSV SINTÉTICO — no se toca un PDF real ni se invoca tesseract.
//
// Lo que se falsea acá no es "¿parsea un TSV?" sino las cuatro creencias de las que
// depende que todo lo demás siga funcionando sin tocarse:
//   1. LAS UNIDADES. Píxeles a 300dpi vs. puntos: si no se convierte, `agruparFilas`
//      parte cada fila en varias, en silencio, y las filas a medias parecen datos.
//   2. Las filas de estructura de tesseract (conf -1, texto vacío) NO son palabras.
//   3. La confianza VIAJA. Sin ella, un valor mal leído es indistinguible de uno bueno.
//   4. Una palabra dudosa se MARCA, no se descarta: descartarla borra una columna
//      entera sin decir nada.
// Correr: node --test scripts/lib/ocr-tsv.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTsv, sospechosas, confianzaMinima, capaDeTextoVacia } from "./ocr-tsv.mjs";
import { agruparFilas } from "./pdf-estado.mjs";

const H = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext";
// `linea` NO es decorado: es la línea que tesseract ya segmentó, y de ella sale la banda
// vertical de la palabra (ver cabecera de ocr-tsv). Dos palabras de filas impresas distintas
// llevan líneas distintas; un TSV que las ponga todas en la línea 1 no es un TSV de tesseract.
const fila = ({ pag = 1, left, top, width = 40, height = 10, conf = 95, text, linea = 1 }) =>
  `5\t${pag}\t1\t1\t${linea}\t1\t${left}\t${top}\t${width}\t${height}\t${conf}\t${text}`;

test("mapea left/top/width a x/y/x2 y conserva el texto", () => {
  const [p] = parseTsv([H, fila({ left: 144, top: 288, width: 72, text: "SALDO" })].join("\n"), { dpi: 72 });
  assert.equal(p.palabras.length, 1);
  assert.deepEqual(
    { x: p.palabras[0].x, y: p.palabras[0].y, x2: p.palabras[0].x2, texto: p.palabras[0].texto },
    { x: 144, y: 288, x2: 216, texto: "SALDO" },
  );
});

test("ROJO→VERDE: misma agrupación de filas a 72 y a 300 dpi", () => {
  // El bug que este test existe para impedir: pasar píxeles crudos. `agruparFilas` usa
  // tol=3.0 EN PUNTOS. A 300dpi, dos palabras de la misma fila visual pueden diferir 10px
  // (=2.4pt, misma fila) y sin convertir se leerían como 10pt → dos filas. La tabla se
  // desarma sin un solo error, y lo que sale parece datos.
  const enPuntos = [
    fila({ left: 100, top: 200, text: "FECHA", linea: 1 }),
    fila({ left: 200, top: 202, text: "CORTE", linea: 1 }),   // 2pt de diferencia: MISMA fila
    fila({ left: 100, top: 260, text: "PAGO", linea: 2 }),    // otra fila
  ];
  const escala = 300 / 72;
  const enPixeles = [
    fila({ left: Math.round(100 * escala), top: Math.round(200 * escala), width: Math.round(40 * escala), text: "FECHA", linea: 1 }),
    fila({ left: Math.round(200 * escala), top: Math.round(202 * escala), width: Math.round(40 * escala), text: "CORTE", linea: 1 }),
    fila({ left: Math.round(100 * escala), top: Math.round(260 * escala), width: Math.round(40 * escala), text: "PAGO", linea: 2 }),
  ];
  const a = agruparFilas(parseTsv([H, ...enPuntos].join("\n"), { dpi: 72 })[0].palabras);
  const b = agruparFilas(parseTsv([H, ...enPixeles].join("\n"), { dpi: 300 })[0].palabras);
  assert.equal(a.length, 2, "el caso de control ya estaba mal");
  assert.equal(b.length, a.length, "a 300dpi las filas se partieron: faltó convertir píxeles a puntos");
  assert.deepEqual(b.map((f) => f.map((w) => w.texto)), a.map((f) => f.map((w) => w.texto)));
});

test("ROJO→VERDE: el signo suelto de una fila NO se cae de su fila", () => {
  // Números MEDIDOS de un `tesseract --psm 6 … tsv` a 300 dpi sobre un estado SINTÉTICO
  // (tests/herramientas/fixture-a-pdf.mjs --imagen). La fila es [fecha][fecha][desc][desc][−][importe]
  // y el `-` de la columna de signo reporta top=562 contra 549..557 del resto: 13 px = 3.1 pt,
  // apenas por encima del `tol = 3.0` de agruparFilas. Con la banda tomada de la TINTA, la fila
  // se parte y el signo se pierde ⇒ un ABONO entra como CARGO y sólo el cuadre lo delata.
  // Con la banda tomada de la LÍNEA que tesseract ya segmentó, la fila es una.
  const tsv = [H,
    fila({ left: 159, top: 553, width: 140, height: 18, text: "20-ENE-2026", linea: 3 }),
    fila({ left: 522, top: 557, width: 140, height: 18, text: "20-ENE-2026", linea: 3 }),
    fila({ left: 848, top: 553, width: 65, height: 18, text: "PAGO", linea: 3 }),
    fila({ left: 965, top: 549, width: 110, height: 32, text: "RECIBIDO", linea: 3 }),
    fila({ left: 2152, top: 562, width: 6, height: 3, text: "-", linea: 3 }),
    fila({ left: 2185, top: 554, width: 57, height: 17, text: "50.00", linea: 3 }),
  ].join("\n");
  const [p] = parseTsv(tsv, { dpi: 300 });
  const filas = agruparFilas(p.palabras);
  assert.equal(filas.length, 1, "la fila se partió: el signo quedó fuera de su movimiento");
  assert.deepEqual(filas[0].map((w) => w.texto), ["20-ENE-2026", "20-ENE-2026", "PAGO", "RECIBIDO", "-", "50.00"]);
});

test("sin las columnas de línea, la banda sigue siendo el top de la palabra (sin regresión)", () => {
  const H2 = "left\ttop\twidth\theight\tconf\ttext";
  const [p] = parseTsv([H2, "144\t288\t72\t10\t95\tSALDO"].join("\n"), { dpi: 72 });
  assert.equal(p.palabras[0].y, 288);
});

test("las filas de estructura de tesseract no son palabras", () => {
  const tsv = [
    H,
    "1\t1\t0\t0\t0\t0\t0\t0\t2480\t3508\t-1\t",     // nivel página
    "2\t1\t1\t0\t0\t0\t100\t100\t500\t200\t-1\t",   // nivel bloque
    fila({ left: 100, top: 100, text: "TASA" }),
    fila({ left: 200, top: 100, conf: 90, text: "   " }),  // sólo espacios
  ].join("\n");
  const [p] = parseTsv(tsv, { dpi: 72 });
  assert.deepEqual(p.palabras.map((w) => w.texto), ["TASA"]);
});

test("la confianza viaja con cada palabra", () => {
  const [p] = parseTsv([H, fila({ left: 10, top: 10, conf: 41, text: "45.5" })].join("\n"), { dpi: 72 });
  assert.equal(p.palabras[0].conf, 41);
});

test("una palabra dudosa se MARCA, no se descarta", () => {
  const tsv = [H,
    fila({ left: 10, top: 10, conf: 95, text: "TASA" }),
    fila({ left: 60, top: 10, conf: 41, text: "45.5" }),
  ].join("\n");
  const [p] = parseTsv(tsv, { dpi: 72 });
  assert.equal(p.palabras.length, 2, "descartar la palabra dudosa borraría la columna sin avisar");
  assert.deepEqual(sospechosas(p.palabras).map((w) => w.texto), ["45.5"]);
  assert.equal(confianzaMinima(p.palabras), 41);
});

test("multipágina: se separa por page_num y sale ordenado", () => {
  const tsv = [H,
    fila({ pag: 2, left: 10, top: 10, text: "B" }),
    fila({ pag: 1, left: 10, top: 10, text: "A" }),
  ].join("\n");
  const ps = parseTsv(tsv, { dpi: 72 });
  assert.deepEqual(ps.map((p) => p.numero), [1, 2]);
  assert.deepEqual(ps.map((p) => p.palabras[0].texto), ["A", "B"]);
});

test("el texto puede traer comillas sin romper el parseo", () => {
  // Nada de CSV quoting: el separador es tab y tesseract nunca mete uno en el texto.
  const [p] = parseTsv([H, fila({ left: 10, top: 10, text: '"PAGO" 15% (A&B)' })].join("\n"), { dpi: 72 });
  assert.equal(p.palabras[0].texto, '"PAGO" 15% (A&B)');
});

test("un TSV que no es de tesseract falla fuerte, no devuelve vacío", () => {
  // Devolver [] acá haría que un PDF ilegible se vea igual que uno sin movimientos.
  assert.throws(() => parseTsv("a\tb\tc\n1\t2\t3"), /columnas de tesseract/);
});

test("TSV vacío da una página vacía, no un error", () => {
  assert.deepEqual(parseTsv(""), [{ numero: 1, palabras: [] }]);
  assert.deepEqual(parseTsv(H), [{ numero: 1, palabras: [] }]);
});

test("capaDeTextoVacia distingue un PDF de imagen de uno con texto", () => {
  assert.equal(capaDeTextoVacia([{ numero: 1, palabras: [] }]), true);
  const muchas = Array.from({ length: 40 }, (_, i) => ({ x: i, y: 0, x2: i + 1, texto: "x" }));
  assert.equal(capaDeTextoVacia([{ numero: 1, palabras: muchas }]), false);
});
