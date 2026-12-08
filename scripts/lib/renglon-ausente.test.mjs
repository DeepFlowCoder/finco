// tanda: rapida
// Tests del veto por RENGLÓN AUSENTE — §DL, recibo 0216. Fixtures SINTÉTICAS.
//   node --test scripts/lib/renglon-ausente.test.mjs
//
// Toda cifra de este archivo es INVENTADA acá, redonda y en centavos. Ningún dato viene de un
// estado real, ni recortado.
//
// LAS DOS DIRECCIONES SE MIDEN, y la segunda es la que impide que esto sea un freno ciego: el veto
// muerde donde la página tiene lugar para otro renglón, y NO muerde sobre el caso legítimo que
// tiene la MISMA aritmética (un importe mal leído hacia abajo, con la página limpia).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { geometriaDelDetalle, caeEnColumnaDeDinero, UMBRAL_RENGLON_VACIO, MIN_PASOS_TIPICOS, GLOSAS_DE_GEOMETRIA, EVIDENCIAS, CEGUERAS } from "./renglon-ausente.mjs";
import { acusarPorCadena, indiciosDeRenglonAusente, lineasDeAcusacion, glosaDeAcusacion } from "./filas-sospechosas.mjs";
import { propuestasDeLaCadena } from "./tercer-lector.mjs";
import { arbitrarPorElCuadre } from "./doble-lectura.mjs";
import { parsePaginas, extraerMovimientos, extraerTotales, PERFILES } from "./pdf-estado.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FIX = join(RAIZ, "tests", "fixtures", "pdf-estado");
const leer = (n) => readFileSync(join(FIX, n), "utf8");
const DEB = PERFILES["santander-débito"];

/** Levanta un fixture entero por el camino real, con la geometría como la arma el CLI. */
function delDocumento(fixture, { conGeometria = true } = {}) {
  const pgs = parsePaginas(leer(fixture));
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: DEB });
  const totales = extraerTotales(pgs, DEB);
  const geometria = conGeometria ? geometriaDelDetalle(pgs, { perfil: DEB, filas: r.filas, perdidas: r.perdidas }) : null;
  const acusacion = acusarPorCadena(r.filas, { convencion: DEB.convencionSaldo, omitidas: r.omitidas, totales, perdidas: r.perdidas, geometria });
  return { pgs, r, totales, geometria, acusacion };
}

// ─── DIRECCIÓN 1: EL VETO MUERDE DONDE FALTA UN RENGLÓN ─────────────────────────────────────

test("§RA-1 — LA REPRODUCCIÓN: un renglón ausente SIN RASTRO ya no se funde con su vecino", () => {
  const { r, totales, acusacion } = delDocumento("estado-santander-debito-ausente-sin-rastro.xhtml");
  // El defecto está ahí: seis filas de siete, y NADA reportado.
  assert.equal(r.filas.length, 6);
  assert.deepEqual(r.omitidas, []);
  assert.deepEqual(r.perdidas, []);
  assert.deepEqual(acusacion.acusadas, [{ ref: "p2:4", motivo: "monto-sospechoso" }], "la cadena acusa al VECINO");

  // EL PELIGRO, MEDIDO —sin esto el test sería vacuo—: la propuesta que la cadena haría PASA
  // TODOS LOS JUECES. El salto del saldo, propuesto a mano, cuadra exacto por los dos lados.
  const fila4 = r.filas.find((f) => f.ref === "p2:4");
  const fila3 = r.filas.find((f) => f.ref === "p2:3");
  const fundida = { ref: "p2:4", centavos: fila4.saldo_centavos - fila3.saldo_centavos, por: "cadena-de-saldo" };
  const peligro = arbitrarPorElCuadre({ filas: r.filas, acusadas: ["p2:4"], totales, propuestas: [fundida] });
  assert.equal(peligro.resuelto, true, "sin el veto, el árbitro escribiría DOS movimientos en una fila");
  assert.deepEqual({ c: peligro.composicion.cargos, p: peligro.composicion.pagos }, { c: "cuadra", p: "cuadra" });

  // EL VETO: la página tiene un renglón vacío entre p2:3 y p2:4.
  const im = acusacion.implicaciones.find((x) => x.ref === "p2:4");
  assert.equal(im.fundamento, "posible-renglon-ausente");
  assert.equal(im.evidencia, "renglon-vacio");
  assert.equal(im.centavos, null, "un importe que nadie va a poder usar no se emite");
  assert.deepEqual(im.entre, ["p2:3", "p2:4"]);
  const tl = propuestasDeLaCadena(acusacion, {});
  assert.deepEqual(tl.propuestas, [], "el tercer lector NO propone");
  const arb = arbitrarPorElCuadre({ filas: r.filas, acusadas: ["p2:4"], totales, propuestas: tl.propuestas });
  assert.equal(arb.resuelto, false);
  assert.equal(arb.motivo, "sin-propuestas");
  assert.deepEqual(indiciosDeRenglonAusente(acusacion).map((x) => x.ref), ["p2:4"]);
});

test("§RA-2 — un renglón ausente CON TINTA (fecha leída como letra): la banda no capturada lo delata", () => {
  const { r, acusacion } = delDocumento("estado-santander-debito-ausente-con-tinta.xhtml");
  assert.equal(r.filas.length, 6);
  assert.deepEqual(r.omitidas, [], "la banda sin fecha no es candidata: se pierde EN SILENCIO");
  const im = acusacion.implicaciones.find((x) => x.ref === "p2:5");
  assert.equal(im.fundamento, "posible-renglon-ausente");
  assert.equal(im.evidencia, "tinta-de-movimiento");
  assert.deepEqual(im.entre, ["p2:3", "p2:5"]);
  assert.deepEqual(propuestasDeLaCadena(acusacion, {}).propuestas, []);
});

// ─── DIRECCIÓN 2: NO MUERDE SOBRE EL CASO LEGÍTIMO CON LA MISMA ARITMÉTICA ──────────────────

test("§RA-3 — EL CONTROL: un importe mal leído HACIA ABAJO, con la página limpia, se sigue resolviendo", () => {
  // Misma forma aritmética que la fusión —implicado MAYOR que el leído, misma columna— y es una
  // mala lectura de verdad. Medido en un estado real (recibo 0216 §medición): existe.
  const { r, totales, acusacion } = delDocumento("estado-santander-debito-mal-leido-hacia-abajo.xhtml");
  assert.equal(r.filas.length, 7, "no falta ningún renglón");
  const im = acusacion.implicaciones.find((x) => x.ref === "p2:6");
  assert.equal(im.fundamento, "corroborado");
  assert.ok(Math.abs(im.centavos) > Math.abs(r.filas.find((f) => f.ref === "p2:6").monto_centavos), "implicado MAYOR que el leído");
  const tl = propuestasDeLaCadena(acusacion, {});
  assert.equal(tl.propuestas.length, 1);
  assert.equal(tl.propuestas[0].centavos, -230000, "el importe que el documento imprime");
  const arb = arbitrarPorElCuadre({ filas: r.filas, acusadas: ["p2:6"], totales, propuestas: tl.propuestas });
  assert.equal(arb.resuelto, true);
});

test("§RA-4 — un importe en la DESCRIPCIÓN no es tinta de movimiento (forma medida en pasos sanos)", () => {
  const { geometria } = delDocumento("estado-santander-debito-mal-leido-hacia-abajo.xhtml");
  // Entre p2:4 (la comisión) y p2:6 (el traspaso) está la segunda banda de la descripción, con un
  // token `IMPORTE` en la columna de DESCRIPCIÓN.
  assert.deepEqual(geometria.juzgarPaso("p2:4", "p2:6"), { veredicto: "limpia" });
  const cols = DEB.calibrar(parsePaginas(leer("estado-santander-debito-mal-leido-hacia-abajo.xhtml")));
  assert.equal(caeEnColumnaDeDinero(cols.deposito - 1, cols), true, "pegado a la columna de depósito: dinero");
  assert.equal(caeEnColumnaDeDinero(250, cols), false, "en la descripción: no");
  assert.equal(caeEnColumnaDeDinero(250, null), null, "sin columnas no se sabe");
});

test("§RA-5 — los fixtures LEGÍTIMOS del carril no cambian de veredicto con la geometría", () => {
  for (const f of ["mal-leido", "hueco-y-mal-leido", "manual-importe", "cadena-propone-lados-cortos", "fila-perdida"]) {
    const sin = delDocumento(`estado-santander-debito-${f}.xhtml`, { conGeometria: false }).acusacion;
    const con = delDocumento(`estado-santander-debito-${f}.xhtml`).acusacion;
    assert.deepEqual(con.implicaciones, sin.implicaciones, `${f}: implicaciones`);
    assert.deepEqual(con.reconstrucciones, sin.reconstrucciones, `${f}: reconstrucciones`);
    assert.deepEqual(indiciosDeRenglonAusente(con), [], `${f}: sin indicio`);
  }
});

// ─── LA GEOMETRÍA CIEGA NO ES LIMPIA ─────────────────────────────────────────────────────────

/** Una cuenta que cierra con el traspaso mal leído HACIA ARRIBA y HACIA ABAJO. */
const SANA = [
  { ref: "p2:2", monto_centavos: 500000, saldo_centavos: 1500000 },
  { ref: "p2:3", monto_centavos: -120000, saldo_centavos: 1380000 },
  { ref: "p2:4", monto_centavos: -230000, saldo_centavos: 1150000 },
  { ref: "p2:5", monto_centavos: 50000, saldo_centavos: 1200000 },
];
const EXTREMOS = { totales: { verificable: true, saldo_anterior: 1000000, saldo_cierre: 1200000 } };
const conMonto = (c) => SANA.map((f) => (f.ref === "p2:4" ? { ...f, monto_centavos: c } : f));

test("§RA-6 — sin geometría: un implicado MAYOR no se emite; uno MENOR sí (la condición necesaria)", () => {
  // Un renglón ausente de la MISMA columna siempre AGRANDA el salto. Si el implicado es menor que
  // el leído, la fusión es imposible y la de la otra columna la niega el árbitro por los dos lados.
  const mayor = acusarPorCadena(conMonto(-130000), { convencion: "activo", ...EXTREMOS });
  assert.deepEqual(mayor.implicaciones, [{ ref: "p2:4", centavos: null, fundamento: "renglon-ausente-no-descartable", ceguera: "sin-geometria" }]);
  assert.deepEqual(propuestasDeLaCadena(mayor, {}).propuestas, []);
  const menor = acusarPorCadena(conMonto(-280000), { convencion: "activo", ...EXTREMOS });
  assert.deepEqual(menor.implicaciones, [{ ref: "p2:4", centavos: -230000, fundamento: "corroborado" }]);
  // Una ceguera NO es un indicio: no rechaza el mes, sólo calla la propuesta.
  assert.deepEqual(indiciosDeRenglonAusente(mayor), []);
});

/** Páginas en memoria: cada renglón es [y, ...palabras {x, x2, texto}]. Encabezado incluido. */
function pagina(numero, renglones) {
  const palabras = [
    { x: 368, y: 60, x2: 413, texto: "DEPÓSITO" }, { x: 441, y: 60, x2: 475, texto: "RETIRO" }, { x: 522, y: 60, x2: 550, texto: "SALDO" },
  ];
  for (const [y, ...ws] of renglones) for (const w of ws) palabras.push({ ...w, y });
  return { numero, palabras };
}
const fecha = (d) => ({ x: 48, x2: 109, texto: `${d}-ENE-2026` });
const desc = { x: 175, x2: 220, texto: "PAGO" };
const ret = { x: 470, x2: 500, texto: "100.00" };
const sal = { x: 550, x2: 580, texto: "900.00" };
const mov = (y, d) => [y, fecha(d), desc, ret, sal];
const nodo = (pagina, fila, y) => ({ ref: `p${pagina}:${fila}`, pagina, y0: y, y1: y });

test("§RA-7 — el umbral es el punto MEDIO entre un renglón y dos, contra el paso de las OTRAS filas", () => {
  assert.equal(UMBRAL_RENGLON_VACIO, 1.5);
  const juzgar = (salto) => {
    const ys = [100, 110, 120, 130, 130 + salto, 140 + salto];
    const pgs = [pagina(2, ys.map((y, i) => mov(y, 10 + i)))];
    const filas = ys.map((y, i) => nodo(2, i + 2, y));
    return geometriaDelDetalle(pgs, { perfil: DEB, filas }).juzgarPaso("p2:5", "p2:6");
  };
  assert.deepEqual(juzgar(10), { veredicto: "limpia" }, "un renglón de distancia");
  assert.deepEqual(juzgar(14), { veredicto: "limpia" }, "1.4 pasos: todavía un renglón");
  assert.deepEqual(juzgar(16), { veredicto: "indicio", evidencia: "renglon-vacio" }, "1.6 pasos: cabe otro");
  assert.deepEqual(juzgar(20), { veredicto: "indicio", evidencia: "renglon-vacio" }, "dos renglones");
});

test("§RA-8 — el paso típico NO se estima con el paso juzgado, y pide al menos MIN_PASOS_TIPICOS", () => {
  assert.equal(MIN_PASOS_TIPICOS, 3);
  // Dos pasos de 10 y el juzgado de 20: con el juzgado adentro la mediana diría 10 (o 15), y sin
  // él quedan DOS — no alcanzan. Ciega, jamás limpia.
  const ys = [100, 110, 120, 140];
  const pgs = [pagina(2, ys.map((y, i) => mov(y, 10 + i)))];
  const filas = ys.map((y, i) => nodo(2, i + 2, y));
  assert.deepEqual(geometriaDelDetalle(pgs, { perfil: DEB, filas }).juzgarPaso("p2:4", "p2:5"), { veredicto: "ciega", motivo: "sin-paso-tipico" });
});

test("§RA-9 — las cegueras se NOMBRAN: extremo, salto de página, sin columnas, fila sin banda", () => {
  const ys = [100, 110, 120, 130, 140];
  const pgs = [pagina(2, ys.map((y, i) => mov(y, 10 + i))), pagina(3, [mov(100, 20)])];
  const filas = [...ys.map((y, i) => nodo(2, i + 2, y)), nodo(3, 2, 100)];
  const g = geometriaDelDetalle(pgs, { perfil: DEB, filas });
  assert.deepEqual(g.juzgarPaso(null, "p2:2"), { veredicto: "ciega", motivo: "extremo-del-bloque" });
  assert.deepEqual(g.juzgarPaso("p2:6", "p3:2"), { veredicto: "ciega", motivo: "salto-de-pagina" });
  assert.deepEqual(g.juzgarPaso("p2:6", "p9:9"), { veredicto: "ciega", motivo: "fila-sin-banda" });
  const sinCols = geometriaDelDetalle(pgs, { perfil: { leerFecha: DEB.leerFecha }, filas });
  assert.deepEqual(sinCols.juzgarPaso("p2:3", "p2:4"), { veredicto: "ciega", motivo: "sin-columnas" });
  for (const k of [...EVIDENCIAS, ...CEGUERAS]) assert.ok(GLOSAS_DE_GEOMETRIA[k], `glosa de ${k}`);
});

test("§RA-10 — la TINTA cruza el salto de página: una fecha o un importe de dinero arriba de B lo delata", () => {
  const ys = [100, 110, 120, 130, 140];
  const filas = [...ys.map((y, i) => nodo(2, i + 2, y)), nodo(3, 3, 110)];
  // en la página 3, ARRIBA de la fila capturada, una banda con importes en retiro y saldo y sin fecha legible
  const pgs = [pagina(2, ys.map((y, i) => mov(y, 10 + i))), pagina(3, [[100, { x: 48, x2: 109, texto: "2O-ENE-2026" }, desc, ret, sal], mov(110, 21)])];
  assert.deepEqual(geometriaDelDetalle(pgs, { perfil: DEB, filas }).juzgarPaso("p2:6", "p3:3"), { veredicto: "indicio", evidencia: "tinta-de-movimiento" });
  // y una banda que ABRE con fecha, aunque sus importes no se lean, también
  const pgs2 = [pagina(2, ys.map((y, i) => mov(y, 10 + i))), pagina(3, [[100, fecha(20), desc], mov(110, 21)])];
  assert.deepEqual(geometriaDelDetalle(pgs2, { perfil: DEB, filas }).juzgarPaso("p2:6", "p3:3"), { veredicto: "indicio", evidencia: "tinta-de-movimiento" });
});

test("§RA-11 — §DL-R: una reconstrucción también se veta con un indicio positivo (y sólo con él)", () => {
  // La fixture de la fila perdida: con la página limpia, la reconstrucción sigue corroborada.
  const limpio = delDocumento("estado-santander-debito-fila-perdida.xhtml").acusacion;
  assert.ok(limpio.reconstrucciones.every((x) => x.fundamento === "corroborado"));
  // Si la geometría dice que entre la perdida y la de arriba hay OTRO renglón, no se reinstala.
  const pgs = parsePaginas(leer("estado-santander-debito-fila-perdida.xhtml"));
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: DEB });
  const totales = extraerTotales(pgs, DEB);
  const geometria = { juzgarPaso: () => ({ veredicto: "indicio", evidencia: "renglon-vacio" }) };
  const a = acusarPorCadena(r.filas, { convencion: "activo", omitidas: r.omitidas, totales, perdidas: r.perdidas, geometria });
  assert.ok(a.reconstrucciones.length > 0);
  for (const x of a.reconstrucciones) {
    assert.equal(x.fundamento, "posible-renglon-ausente");
    assert.equal(x.centavos, null);
  }
  // Y una ceguera NO veta una reconstrucción: no hay importe leído contra el cual acotarla.
  const ciega = { juzgarPaso: () => ({ veredicto: "ciega", motivo: "salto-de-pagina" }) };
  const b = acusarPorCadena(r.filas, { convencion: "activo", omitidas: r.omitidas, totales, perdidas: r.perdidas, geometria: ciega });
  assert.deepEqual(b.reconstrucciones, limpio.reconstrucciones);
});

test("§RA-12 — el reporte NOMBRA el renglón ausente y no publica un importe (leak-safe)", () => {
  const { acusacion } = delDocumento("estado-santander-debito-ausente-sin-rastro.xhtml");
  const texto = lineasDeAcusacion(acusacion).join("\n");
  assert.match(texto, /RENGLÓN AUSENTE entre p2:3 y p2:4 \[renglon-vacio\]/);
  assert.doesNotMatch(texto, /\d[\d,]*\.\d{2}/, "ni un importe");
  assert.doesNotMatch(texto, /300000|230000|70000/);
  assert.ok(glosaDeAcusacion("posible-renglon-ausente"));
  assert.ok(glosaDeAcusacion("renglon-ausente-no-descartable"));
});

test("§RA-13 — el CLI real rechaza el mes ANTES del segundo lector y del árbitro; el control legítimo sigue entrando", () => {
  const tmp = mkdtempSync(join(tmpdir(), "renglon-ausente-"));
  try {
    const pdf = (n) => {
      const ruta = join(tmp, `${n}.pdf`);
      writeFileSync(ruta, pdfDeTexto(parseFixture(leer(`estado-santander-debito-${n}.xhtml`))));
      return ruta;
    };
    const ausente = pdf("ausente-sin-rastro");
    const control = pdf("mal-leido-hacia-abajo");
    const ingerir = (file, ...banderas) => {
      const r = spawnSync(process.execPath, [join(RAIZ, "scripts", "ingesta-pdf.mjs"),
        "--file", file, "--institucion", "_cuentas/santander/captacion", "--perfil", "santander-débito",
        "--periodo", "2026-01", "--db", join(tmp, "l.sqlite"), "--dry-run", ...banderas], { encoding: "utf8" });
      return { status: r.status, salida: `${r.stdout}${r.stderr}` };
    };

    const tercero = ingerir(ausente, "--tercer-lector");
    assert.equal(tercero.status, 1, tercero.salida);
    assert.match(tercero.salida, /\[renglon-ausente-sospechado\]/);
    assert.match(tercero.salida, /RENGLÓN AUSENTE entre p2:3 y p2:4 \[renglon-vacio\]/);
    assert.match(tercero.salida, /sh ops\/dev\/corregir\.sh manual <emisor> 2026-01/);
    assert.doesNotMatch(tercero.salida, /PROPONE/, "nada se propone");
    assert.doesNotMatch(tercero.salida, /ARBITRAJE/, "el árbitro no se alcanza");

    const auto = ingerir(ausente, "--doble-lectura", "--tercer-lector", "--reconstruir");
    assert.equal(auto.status, 1, auto.salida);
    assert.match(auto.salida, /\[renglon-ausente-sospechado\]/);
    assert.doesNotMatch(auto.salida, /segunda-lectura/, "rechaza antes del segundo lector");
    assert.doesNotMatch(auto.salida, /ARBITRAJE/);

    const legitimo = ingerir(control, "--tercer-lector");
    assert.equal(legitimo.status, 0, legitimo.salida);
    assert.match(legitimo.salida, /p2:6\s+PROPONE/);
    assert.doesNotMatch(legitimo.salida, /renglon-ausente/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
