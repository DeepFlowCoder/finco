// Intent: the year-end accountant's package (FC-Entry 100; the captain's answers on its plan: six categories, one
// package per person, no statement PDFs). Each package holds only the year's statement movements of the accounts and
// cards whose declared holder is that person, in the six sections; cash, uncategorized movements and accounts without
// a declared holder stay out and are counted; a month without a statement is a gap, never a zero; the sheet totals each
// section and names the certificates to ask for; nothing the privacy detector recognizes leaves; the .zip is reread
// before it is published. Invented household only
// (`tests/herramientas/hogar-contador.mjs`).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

// A lock root of this file's own: the household locks of a real installation stay untouched.
process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "contador-candados-"));
after(() => rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true }));

import { abrirZip } from "./datos-zip.mjs";
import { scanLine } from "./finance-recognizers.mjs";
import { armarPaqueteContador } from "./paquete-contador-disco.mjs";
import { csvDelPaquete, seleccionar } from "./paquete-contador.mjs";
import { CLABE_INVENTADA, CURP_INVENTADA, RFC_INVENTADO, copiaDeHogar, hogarContador } from "../../tests/herramientas/hogar-contador.mjs";

const base = mkdtempSync(join(tmpdir(), "contador-"));
after(() => rmSync(base, { recursive: true, force: true }));
// January 20 of 2026 on the local calendar: the last closed year is 2025.
const AHORA = new Date(2026, 0, 20, 10, 0);
const hogar = hogarContador({ base });
const { raiz } = hogar;
let n = 0;
const carpetaNueva = () => { const d = join(base, `destino-${n++}`); mkdirSync(d); return d; };

/** Builds one package into a new folder and returns its files as text, keyed by name. */
function armar(persona, extra = {}) {
  const carpeta = carpetaNueva();
  const r = armarPaqueteContador({ raiz, destino: join(carpeta, "finco-contador-2025.zip"), anio: "2025", persona, autorizada: null, ahora: AHORA, sincroniza: () => null, ...extra });
  const z = abrirZip(r.destino);
  try { return { r, carpeta, archivos: Object.fromEntries(z.entradas.map((e) => [e.nombre, z.leer(e).toString("utf8")])) }; }
  finally { z.cerrar(); }
}
const filasCsv = (csv) => csv.replace(/^﻿/, "").split("\r\n").filter(Boolean).slice(1);
const fechas = (csv) => filasCsv(csv).map((l) => l.slice(0, 10));

test("Ana's package holds her 2025 statement movements in the six sections and nothing of Beto, the joint or the holderless account", () => {
  const { r, archivos } = armar("Ana");
  // From the fixture: Ana's debit and card movements of 2025 in the six sections, by date. Left out: her December 2024
  // and January 2026 consultations, her cash withdrawal (July 20) and her uncategorized purchase (August 3), Beto's
  // March 15 consultation, the joint account's hospital (May 10) and the holderless account's pharmacy (July 10).
  assert.deepEqual(fechas(archivos["movimientos.csv"]), ["2025-01-15", "2025-02-10", "2025-04-05", "2025-05-31", "2025-06-12", "2025-06-15", "2025-09-01", "2025-10-02"]);
  assert.equal(r.movimientos, 8);
  assert.match(archivos["movimientos.csv"], /^2025-06-15,"PAGO POLIZA ASEGURADORA INVENTADA",-12000\.00,"Banco azul · ORO ··4321","Seguros","Seguros",$/m);
  assert.match(archivos["movimientos.csv"], /^2025-01-15,"DEPOSITO NOMINA EMPRESA INVENTADA",25000\.00,"Banco azul ··1234","Nómina neta depositada","Nómina",$/m);
  // The name is matched as the household matches names: «ana» is Ana.
  assert.deepEqual(fechas(armar("ana").archivos["movimientos.csv"]), fechas(archivos["movimientos.csv"]));
  assert.deepEqual(fechas(armar("Beto").archivos["movimientos.csv"]), ["2025-03-15"]);
});

test("what stayed out is counted on the sheet: cash, uncategorized, the joint account and the one without a holder", () => {
  const { archivos } = armar("Ana");
  const csv = archivos["movimientos.csv"], hoja = archivos["LEEME.html"];
  assert.doesNotMatch(csv, /RETIRO|TIENDA|HOSPITAL/);
  // Beto's uncategorized purchase is his: Ana's sheet counts only her own one.
  assert.match(hoja, /1 movimiento sin categoría · 1 retiro de efectivo\./);
  assert.match(hoja, /1 cuenta sin titular declarado, con 1 movimiento de estas secciones\./);
  assert.match(hoja, /1 cuenta de los dos, con 1 movimiento de estas secciones\./);
});

test("a hand-noted or provisional row never enters, and a withdrawal a rule put in Salud follows Salud", () => {
  const entidadesPorCarpeta = new Map([["banco-a", [{ titular: "Ana" }]]]);
  const fila = (id, categoria, extra = {}) => ({ id, fecha: "2025-03-01", descripcion: "RETIRO CAJERO", monto_centavos: -1000, institucion: "banco-a", categoria, ...extra });
  const { entran, fuera } = seleccionar({
    anio: "2025", persona: "Ana", entidadesPorCarpeta, sinCategoria: "sin-categoria",
    filas: [fila(1, "gasto.efectivo"), fila(2, "gasto.salud"), fila("a:3", "gasto.efectivo", { anotada: true, provisional: true }), fila("p:4", "gasto.salud", { provisional: true })],
  });
  assert.deepEqual(entran.map((f) => [f.id, f.seccion]), [[2, "Salud"]]);
  assert.equal(fuera.efectivo, 1);
});

test("a month without a statement is drawn as a gap and spelled out, and a month before the card existed is blank", () => {
  const hoja = armar("Ana").archivos["LEEME.html"];
  const fila = (etiqueta) => hoja.split('<div class="fila">').find((f) => f.startsWith(`<div class="cuenta">${etiqueta} `));
  const celdas = (f) => [...f.matchAll(/class="cob-mes e-([a-z-]+)"[^>]*>([^<]*)</g)].map((m) => [m[1], m[2]]);
  const debito = fila("Banco azul ··1234");
  assert.deepEqual(celdas(debito), [["cargado", "✓"], ["cargado", "✓"], ["falta", "?"], ...Array(9).fill(["cargado", "✓"])], "March has no statement");
  assert.match(debito, /11 de 12 meses cargados/);
  assert.match(debito, /falta marzo: no es cero/);
  assert.deepEqual(celdas(fila("Banco azul · ORO ··4321")).map(([e]) => e), [...Array(5).fill("nada"), ...Array(7).fill("cargado")], "the card's statements start in June");
  assert.match(hoja, /Sólo suman los meses cargados:<\/b> un mes que falta no es un mes en cero\./);
});

test("when finco cannot read which statements exist, the sheet still lists the person's accounts and says it cannot tell their months", () => {
  // Without its statements folder the coverage map cannot be read (blind), while the ledger still holds the movements.
  const propio = copiaDeHogar(hogar, { base });
  rmSync(join(propio.raiz, "data", "estados_cuenta"), { recursive: true });
  const carpeta = carpetaNueva();
  const r = armarPaqueteContador({ raiz: propio.raiz, destino: join(carpeta, "finco-contador-2025.zip"), anio: "2025", persona: "Ana", autorizada: null, ahora: AHORA, sincroniza: () => null });
  assert.equal(r.movimientos, 8);
  const z = abrirZip(r.destino);
  let hoja;
  try { hoja = z.leer(z.entradas.find((e) => e.nombre === "LEEME.html")).toString("utf8"); } finally { z.cerrar(); }
  const cuentas = [...hoja.matchAll(/<div class="fila"><div class="cuenta">([^<]*)<\/div>\s*<p class="nota">([^<]*)<\/p>/g)].map((m) => [m[1], m[2]]);
  const nota = "finco no pudo leer qué estados de cuenta hay de esta cuenta: no se puede decir qué meses tiene. No es un cero.";
  assert.deepEqual(cuentas, [["Banco azul ··1234", nota], ["Banco azul · ORO ··4321", nota]]);
  assert.doesNotMatch(hoja, /No hay cuentas de esta persona con titular declarado/);
});

test("the sheet totals each section as movimientos.csv adds it up, and names the certificates to ask for: Ana's, never Beto's", () => {
  const ana = armar("Ana").archivos["LEEME.html"];
  const seccion = (hoja, titulo) => hoja.slice(hoja.indexOf(`<h2>${titulo}</h2>`), hoja.indexOf("</section>", hoja.indexOf(`<h2>${titulo}</h2>`)));
  const totales = (hoja) => [...seccion(hoja, "Totales por sección").matchAll(/<tr><td>([^<]*)<\/td><td class="n">(\d+)<\/td><td class="n">([^<]*)<\/td><\/tr>/g)].map((m) => m.slice(1));
  const constancias = (hoja) => [...seccion(hoja, "Constancias que pedir").matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1]);
  // From the fixture: Salud is February's 1,500.00, September's 456.00 and October's 700.00; each other section holds one
  // movement. Ana's interest was paid into her debit account; her own medical policy is with «Aseguradora Inventada»
  // and her mortgage with «banco-hipotecario»; Beto's policy is with «Otra Aseguradora».
  assert.deepEqual(totales(ana), [
    ["Salud", "3", "−$2,656.00"], ["Educación", "1", "−$3,500.00"], ["Seguros", "1", "−$12,000.00"],
    ["Intereses recibidos", "1", "$12.34"], ["Nómina neta depositada", "1", "$25,000.00"], ["Impuestos pagados", "1", "−$4,800.00"],
  ]);
  assert.deepEqual(constancias(ana).slice(0, 3), [
    "La constancia anual de intereses de Banco azul ··1234.",
    "La factura de la prima de tu seguro de gastos médicos con Aseguradora Inventada.",
    "La constancia de intereses reales de tu crédito hipotecario con Banco hipotecario.",
  ]);
  assert.equal(constancias(ana).length, 5, "plus the line for what finco does not know and the employer line");
  assert.doesNotMatch(ana, /Otra Aseguradora/);
  const beto = armar("Beto").archivos["LEEME.html"];
  assert.deepEqual(totales(beto), [
    ["Salud", "1", "−$500.00"], ["Educación", "0", "—"], ["Seguros", "0", "—"],
    ["Intereses recibidos", "0", "—"], ["Nómina neta depositada", "0", "—"], ["Impuestos pagados", "0", "—"],
  ]);
  assert.equal(constancias(beto)[0], "La factura de la prima de tu seguro de gastos médicos con Otra Aseguradora.");
  assert.doesNotMatch(beto, /Aseguradora Inventada|intereses reales|Banco azul/);
});

test("nothing the privacy detector recognizes is in either file; a long number keeps its last four digits", () => {
  const { archivos } = armar("Ana");
  for (const [nombre, texto] of Object.entries(archivos)) {
    texto.split(/\r?\n/).forEach((linea, i) => assert.deepEqual(scanLine(linea), [], `${nombre}:${i + 1}`));
  }
  assert.ok(!archivos["movimientos.csv"].includes(RFC_INVENTADO) && !archivos["movimientos.csv"].includes(CLABE_INVENTADA));
  assert.match(archivos["movimientos.csv"], /^2025-09-01,"FARMACIA INVENTADA RFC \[RFC\] CLABE ••3456",-456\.00,/m);
  assert.deepEqual(Object.keys(archivos).sort(), ["LEEME.html", "movimientos.csv"], "no statement PDF travels");
  assert.doesNotMatch(archivos["LEEME.html"], /<script|<link|<img|src=|url\(|https?:/i);
});

test("a description the cleaning cannot make safe stops the package before anything is written", () => {
  // An access-key-shaped token in a description: the detector flags it and no cleaning rule removes it.
  const clave = "AKIA" + "Q7XW2M4N8P3R5T6Y";
  const propio = copiaDeHogar(hogar, { base });
  const db = new DatabaseSync(propio.libro);
  db.prepare("INSERT INTO transaccion (estado_id, fecha, descripcion, monto_centavos, linea_hash) SELECT id, '2025-11-04', ?, -1000, 'linea-clave' FROM estado_cuenta WHERE institucion = '_cuentas/banco-azul' AND periodo = '2025-11'").run(`CONSULTA DR ${clave}`);
  db.close();
  const carpeta = carpetaNueva();
  assert.throws(() => armarPaqueteContador({ raiz: propio.raiz, destino: join(carpeta, "p.zip"), anio: "2025", persona: "Ana", autorizada: null, ahora: AHORA, sincroniza: () => null }), (e) => e.codigo === "contador-dato-sensible" && !e.message.includes(clave));
  assert.deepEqual(readdirSync(carpeta), []);
});

test("a description is cleaned as printed: identity numbers named, an e-mail named, a long number cut to its last four", () => {
  // Read where the text leaves: the description cell of a one-row movimientos.csv, unquoted.
  const limpiarTexto = (descripcion) => {
    const fila = { fecha: "2025-03-04", descripcion, monto_centavos: -100, seccion: "Salud", categoria: "gasto.salud" };
    const linea = csvDelPaquete([fila], () => "Banco azul", () => "Salud").split("\r\n")[1];
    return /^2025-03-04,"((?:[^"]|"")*)",-1\.00,/.exec(linea)[1].replace(/""/g, '"');
  };
  assert.equal(limpiarTexto(`SPEI ${CLABE_INVENTADA} RFC ${RFC_INVENTADO}`), "SPEI ••3456 RFC [RFC]");
  assert.equal(limpiarTexto(`PAGO${CURP_INVENTADA}X`), "PAGO[CURP]X", "glued to the next word, as banks print it");
  assert.equal(limpiarTexto("PAGO TARJETA 4539 1488 0346 4671"), "PAGO TARJETA ••4671");
  assert.equal(limpiarTexto("POLIZA 77.123.456 GNP"), "POLIZA ••3456 GNP");
  assert.equal(limpiarTexto("AVISO ana.prueba@ejemplo.invalid"), "AVISO [correo]");
  assert.equal(limpiarTexto("FARMACIA SUC 123 $1,234.56"), "FARMACIA SUC 123 $1,234.56", "a branch and an amount stay");
  assert.equal(limpiarTexto("REF\t2025\n0315 ok"), "REF ••0315 ok");
  // A statement may print a number's groups with wide gaps or a spaced dash: it still leaves only as its last four.
  const grupos = ["0123", "4567", "89"];
  for (const separador of ["  ", "    ", "\u00a0\u00a0", " - ", " . ", " – ", "\t\t"]) assert.equal(limpiarTexto(`SPEI ${grupos.join(separador)} OK`), "SPEI ••6789 OK", JSON.stringify(separador));
});

test("the .zip is reread before it is published: a changed .zip or a ledger written meanwhile leaves nothing in the folder", () => {
  const propio = copiaDeHogar(hogar, { base });
  const carpeta = carpetaNueva();
  const pide = (antesDeRelear) => armarPaqueteContador({ raiz: propio.raiz, destino: join(carpeta, "finco-contador-2025.zip"), anio: "2025", persona: "Ana", autorizada: null, ahora: AHORA, sincroniza: () => null, antesDeRelear });
  // One byte of the written .zip changed before the reread: its stored CRC no longer matches what it holds.
  const danar = (zip) => { const b = readFileSync(zip); b[64] ^= 0xff; writeFileSync(zip, b); };
  assert.throws(() => pide(danar), (e) => e.codigo === "contador-zip-distinto");
  assert.deepEqual(readdirSync(carpeta), []);
  const escribir = () => { const d = new DatabaseSync(propio.libro); d.exec("UPDATE transaccion SET monto_centavos = monto_centavos - 1 WHERE id = 1"); d.close(); };
  assert.throws(() => pide(escribir), (e) => e.codigo === "datos-cambio-en-curso");
  assert.deepEqual(readdirSync(carpeta), []);
  assert.equal(pide(() => {}).movimientos, 8);
  assert.deepEqual(readdirSync(carpeta), ["finco-contador-2025.zip"]);
});

test("the package is saved only outside finco's folders and only where the person approved how the folder syncs", () => {
  assert.throws(() => armarPaqueteContador({ raiz, destino: join(raiz, "data", "p.zip"), anio: "2025", persona: "Ana", autorizada: null, ahora: AHORA, sincroniza: () => null }), (e) => e.codigo === "datos-destino-dentro");
  const carpeta = carpetaNueva();
  assert.throws(() => armarPaqueteContador({ raiz, destino: join(carpeta, "p.zip"), anio: "2025", persona: "Ana", autorizada: null, ahora: AHORA, sincroniza: () => "iCloud Drive" }), (e) => e.codigo === "datos-destino-cambio");
  assert.deepEqual(readdirSync(carpeta), []);
  const { r } = armar("Ana", { autorizada: "iCloud Drive", sincroniza: () => "iCloud Drive" });
  assert.equal(r.sincronizada, "iCloud Drive");
});

test("movimientos.csv opens in a spreadsheet as written: a BOM, one header, CRLF, quoted text and no formula", () => {
  const csv = armar("Ana").archivos["movimientos.csv"];
  assert.ok(csv.startsWith('﻿"fecha","descripción","monto","cuenta","sección","categoría","¿factura?"\r\n'));
  assert.ok(csv.endsWith("\r\n") && !/[^\r]\n/.test(csv));
  assert.match(csv, /^2025-10-02,"'=CONSULTA DR ""PEREZ"", SUC NORTE",-700\.00,"Banco azul ··1234","Salud","Salud",$/m);
});

test("an unknown person or year is refused with a sentence and nothing is written", () => {
  const carpeta = carpetaNueva();
  const pide = (persona, anio) => () => armarPaqueteContador({ raiz, destino: join(carpeta, "p.zip"), anio, persona, autorizada: null, ahora: AHORA, sincroniza: () => null });
  assert.throws(pide("Caro", "2025"), (e) => e.codigo === "contador-persona-desconocida");
  assert.throws(pide("Ana", "25"), (e) => e.codigo === "contador-anio-invalido");
  assert.deepEqual(readdirSync(carpeta), []);
});
