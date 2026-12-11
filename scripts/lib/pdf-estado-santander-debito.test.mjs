// Tests de pdf-estado — santander-débito (SPEC-finanzas§ingesta, extensión PDF). Fixtures 100% SINTÉTICOS:
// no hay un solo PDF en el árbol y ningún comercio/monto real toca este archivo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  parsePaginas, agruparFilas, formaToken, firmaFila, extraerMovimientos, extraerTotales,
  verificarContraTotales, PERFILES, columnasSantanderDebito, limiteDetalleSantanderDebito,
  columnaDeImporte, importeNoParseableSantanderDebito, extraerTotalesSantanderDebito,
  MARGEN_BANDA_BLOQUE, bandaDelBloqueSantanderDebito, importePartidoEnTokens,
} from "./pdf-estado.mjs";
import { combinarPorRegion } from "./ocr-regiones.mjs";
import { ladosDelSubChequeo, subChequeoComposicion } from "./movimientos-composicion.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";
import { FIX, leer, debito, pagsDebito } from "../../tests/herramientas/pdf-estado-ayudas.mjs";

// ─── SPEC-F1§A2 — cuenta corriente (débito): el perfil que declara su convención y NADA más ───

test("§A2 — un perfil SIN silueta de fila calibrada RECHAZA nombrado (fail-closed, no cero filas)", () => {
  // Los DOS finales que este guard evita, y los dos son malos: con `esMovimiento: null` un
  // TypeError crudo a mitad del recorrido; con un `() => false` "arreglado", CERO filas
  // capturadas, conteo consistente y exit 0 — el instrumento mintiendo en la dirección que
  // tranquiliza (misma clase que el `--bd` del recibo 0099).
  //
  // El sujeto ya NO es `santander-débito` (su lector nació en el recibo 0113): es un perfil
  // SIN lector, que es lo que el guard vigila. El guard sigue vivo porque el próximo emisor
  // sin calibrar —hsbc, santander-crédito— va a pasar por acá.
  const perfil = { id: "emisor-sin-lector", signo: 1, convencionSaldo: "activo", esMovimiento: null, etiquetasTotales: null };
  const paginas = [{ numero: 1, palabras: [{ texto: "01", x0: 0, x1: 9, top: 10, bottom: 18 }] }];
  const r = extraerMovimientos(paginas, { periodo: "2026-01", perfil });
  assert.equal(r.ok, false, "sin lector calibrado NO se ingiere");
  assert.equal(r.filas.length, 0);
  assert.match(r.errores[0], /perfil-sin-lector-de-movimientos/);
  assert.match(r.errores[0], /emisor-sin-lector/, "el error NOMBRA el perfil, no dice 'algo falló'");
  assert.equal(r.meta.conteo_consistente, false);
});

test("§A2 — los perfiles de CRÉDITO conservan su lector: el guard no los toca", () => {
  for (const id of ["generico", "amex", "bbva"]) {
    assert.equal(typeof PERFILES[id].esMovimiento, "function", `${id} debe seguir leyendo filas`);
    assert.equal(PERFILES[id].convencionSaldo, "deuda", `${id} es una deuda`);
  }
});

test("§A2 — la convención de signo del débito es la CONTRARIA, y se declara una sola vez", () => {
  const debito = PERFILES["santander-débito"];
  assert.equal(debito.convencionSaldo, "activo");
  assert.equal(debito.signo, 1, "(+) abono = entra dinero; la tarjeta usa -1");
  assert.equal(PERFILES.generico.signo, -1, "control: en crédito el importe (+) es un CARGO");
});

// ─── SPEC-F1§A2 / recibo 0113 — EL LECTOR de santander-débito ────────────────────────────
// Todo lo de acá abajo corre sobre `estado-santander-debito-sintetico.xhtml`: cifras
// INVENTADAS, estructura MEDIDA. El fixture reproduce la banda de dos columnas fusionadas y
// los dos señuelos de etiqueta que los estados reales traen.


test("§SD-1 — las COLUMNAS salen del encabezado del documento, no de una constante", () => {
  const c = columnasSantanderDebito(pagsDebito());
  assert.equal(c.ok, true);
  assert.ok(c.deposito < c.retiro && c.retiro < c.saldo, "el orden DEPÓSITO<RETIRO<SALDO es el del documento");
});

test("§SD-2 — SIN encabezado NO hay columnas y NO se ingiere: fail-closed, con motivo", () => {
  // El final que este guard evita: sin columnas no hay de qué lado cae el dinero. Un lector
  // que siguiera adelante no leería "un poco peor" — leería TODO con el mismo signo. Es el
  // defecto del recibo 0101 (el sueldo restando) con la ropa cambiada.
  const sinEncabezado = pagsDebito().map((p) => ({
    ...p,
    palabras: p.palabras.filter((w) => !/^(DEPÓSITO|RETIRO|SALDO)$/.test(w.texto)),
  }));
  assert.equal(columnasSantanderDebito(sinEncabezado).ok, false);
  const r = extraerMovimientos(sinEncabezado, { periodo: "2026-01", perfil: debito() });
  assert.equal(r.ok, false, "sin calibración NO se captura una sola fila");
  assert.equal(r.filas.length, 0);
  assert.equal(r.errores[0].motivo, "encabezado-de-columnas-ausente");
});

test("§SD-3 — el SIGNO lo pone la COLUMNA: depósito (+) y retiro (−), con el importe positivo en las dos", () => {
  const r = extraerMovimientos(pagsDebito(), { periodo: "2026-01", perfil: debito() });
  assert.equal(r.ok, true);
  assert.equal(r.filas.length, 4);
  assert.deepEqual(r.filas.map((f) => Math.sign(f.monto_centavos)), [1, -1, -1, 1],
    "el documento imprime los cuatro importes POSITIVOS; la columna es lo único que los separa");
  assert.equal(r.filas.reduce((a, f) => a + f.monto_centavos, 0), 200000, "Δ del periodo = +2,000.00 (sintético)");
});

test("§SD-4 — el saldo corrido de cada fila SE GUARDA (`saldo_centavos`), y las tarjetas siguen en null", () => {
  const r = extraerMovimientos(pagsDebito(), { periodo: "2026-01", perfil: debito() });
  assert.ok(r.filas.every((f) => Number.isInteger(f.saldo_centavos)), "toda fila de débito trae su saldo");
  assert.equal(r.filas.at(-1).saldo_centavos, 1200000, "el último saldo == el saldo final declarado");
  // control de no-regresión: un perfil de crédito no inventa un saldo por fila.
  const bbva = extraerMovimientos(parsePaginas(leer("estado-bbva-sintetico.xhtml")), { periodo: "2026-08", perfil: PERFILES.bbva });
  assert.ok(bbva.filas.every((f) => f.saldo_centavos === null), "crédito: sin saldo por movimiento");
});

// ── §SD-PIE / §SD-LADOS — DOS TABLAS CON EL MISMO ENCABEZADO (informe finanzas-corriente-filas-de-mas)
// El estado de `corriente` es la carátula de TRES productos y cada uno imprime su tabla de detalle
// con el MISMO encabezado de columnas. Sin límite, las filas de las otras tablas entraban como
// movimientos de la cuenta; si esa tabla suma NETO CERO (un fondo que abre y cierra el mes en
// cero), el cuadre neto no lo ve. Dos piezas, y las dos se miden: (a) el detalle acaba en el pie
// `TOTAL` de SU tabla; (b) una cuenta exige que cierren los DOS lados. Material SINTÉTICO.
const pagsDosTablas = () => parsePaginas(leer("estado-santander-debito-dos-tablas.xhtml"));
const sinLimiteDebito = () => ({ ...debito(), limiteDeDetalle: undefined });

test("§SD-PIE-1 — CONTROL: sin límite, la segunda tabla de neto cero entra y el NETO cuadra igual (el defecto)", () => {
  const pgs = pagsDosTablas();
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: sinLimiteDebito() });
  const tot = extraerTotalesSantanderDebito(pgs);
  assert.equal(r.filas.length, 6, "las 4 de la cuenta + las 2 de la segunda tabla");
  assert.equal(verificarContraTotales(r.filas, tot, 0).ok, true, "el neto cero esconde las filas de más");
  const lados = ladosDelSubChequeo(subChequeoComposicion(r.filas, tot));
  assert.equal(lados.ok, false, "los DOS lados sí las ven");
  assert.equal(lados.motivo, "composicion-no-cuadra-por-lados");
  assert.equal(lados.cargos, "sobra");
  assert.equal(lados.pagos, "sobra");
});

test("§SD-PIE-2 — con el límite, sólo entra la primera tabla y la segunda queda EN EL CAJÓN (no se pierde)", () => {
  const pgs = pagsDosTablas();
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: debito() });
  const tot = extraerTotalesSantanderDebito(pgs);
  assert.equal(r.filas.length, 4, "el pie de la primera tabla cierra su detalle");
  assert.equal(verificarContraTotales(r.filas, tot, 0).ok, true);
  assert.equal(ladosDelSubChequeo(subChequeoComposicion(r.filas, tot)).ok, true, "y los dos lados cierran");
  const alCajon = r.omitidas.filter((x) => x.motivo === "fuera-del-detalle-cuadrable");
  assert.equal(alCajon.length, 2);
  assert.equal(r.fueraDelDetalle.length, 2, "las dos filas de la otra tabla se conservan");
  assert.ok(r.fueraDelDetalle.every((x) => x.clasificacion === "no-establecida"),
    "se leen con el mapa de otra tabla: ni cargo ni abono establecidos");
  assert.equal(r.meta.conteo_consistente, true);
});

test("§SD-PIE-3 — el pie se busca DESPUÉS del encabezado que calibró las columnas, y se reconoce por FORMA", () => {
  const pgs = pagsDosTablas();
  const enc = columnasSantanderDebito(pgs);
  assert.equal(enc.ok, true);
  assert.ok(Number.isInteger(enc.pagina) && Number.isInteger(enc.fila), "la calibración dice DÓNDE halló el encabezado");
  const lim = limiteDetalleSantanderDebito(pgs);
  assert.ok(lim, "el pie de la primera tabla se halla");
  assert.ok(lim.pagina > enc.pagina || (lim.pagina === enc.pagina && lim.fila > enc.fila), "y está después del encabezado");
  const filaPie = agruparFilas(pgs.find((p) => p.numero === lim.pagina).palabras)[lim.fila];
  assert.equal(filaPie[0].texto, "TOTAL");

  // Un `TOTAL` con importe ARRIBA del encabezado (la portada) no puede cerrar una tabla que no empezó.
  const conTotalArriba = pagsDebito();
  const pgEnc = conTotalArriba.find((p) => p.numero === enc.pagina);
  const yEnc = Math.min(...agruparFilas(pgEnc.palabras)[enc.fila].map((w) => w.y));
  pgEnc.palabras.push(
    { x: 48, y: yEnc - 30, x2: 81.6, texto: "TOTAL" },
    { x: 529.6, y: yEnc - 30, x2: 580, texto: "9,999.00" },
  );
  assert.equal(columnasSantanderDebito(conTotalArriba).fila, enc.fila + 1, "control: el renglón agregado quedó ARRIBA");
  assert.equal(limiteDetalleSantanderDebito(conTotalArriba), null, "un TOTAL de la portada no es el pie");

  // `TOTALES` no es `TOTAL`: el pie abre con la palabra, no con un prefijo de ella.
  const pgsTotales = pagsDosTablas();
  for (const p of pgsTotales) for (const w of p.palabras) if (w.texto === "TOTAL") w.texto = "TOTALES";
  assert.equal(limiteDetalleSantanderDebito(pgsTotales), null);

  // Un `TOTAL` SIN importe tampoco es el pie: el pie de una tabla de dinero trae su cifra.
  const pgsSinImporte = pagsDosTablas();
  const pgPie = pgsSinImporte.find((p) => p.numero === lim.pagina);
  const yPie = filaPie[0].y;
  pgPie.palabras = pgPie.palabras.filter((w) => !(w.y === yPie && formaToken(w.texto) === "IMPORTE"));
  assert.equal(limiteDetalleSantanderDebito(pgsSinImporte), null);
});

test("§SD-PIE-4 — sin pie hallado, el alcance de siempre: la fixture sin segunda tabla no se mueve ni una fila", () => {
  const pgs = pagsDebito();
  assert.equal(limiteDetalleSantanderDebito(pgs), null);
  const con = extraerMovimientos(pgs, { periodo: "2026-01", perfil: debito() });
  const sin = extraerMovimientos(pgs, { periodo: "2026-01", perfil: sinLimiteDebito() });
  assert.deepEqual(con, sin);
});

test("§SD-PIE-5 — una segunda tabla de neto DISTINTO de cero ya rompía el cuadre; con el límite cuadra", () => {
  const pgs = parsePaginas(leer("estado-santander-debito-dos-tablas-neto-no-cero.xhtml"));
  const tot = extraerTotalesSantanderDebito(pgs);
  const sinLim = extraerMovimientos(pgs, { periodo: "2026-01", perfil: sinLimiteDebito() });
  const v = verificarContraTotales(sinLim.filas, tot, 0);
  assert.equal(sinLim.filas.length, 4, "dos filas de la cuenta y dos de la tabla posterior");
  assert.equal(v.ok, false);
  assert.equal(v.direccion, "sobra");
  const conLim = extraerMovimientos(pgs, { periodo: "2026-01", perfil: debito() });
  assert.equal(conLim.filas.length, 2);
  assert.equal(verificarContraTotales(conLim.filas, tot, 0).ok, true);
  assert.equal(conLim.fueraDelDetalle.length, 2);
});

// El CLI real, sobre un PDF fabricado de la fixture. `--dry-run` es una salida REAL del CLI: no
// puede reportar CUADRA sobre una composición que ya se sabe rota.
function dryRunDebito(xhtml, institucion = "_cuentas/santander/corriente", perfil = "santander-débito") {
  const tmp = mkdtempSync(join(tmpdir(), "santander-debito-dos-tablas-"));
  try {
    const pdf = join(tmp, "estado.pdf");
    writeFileSync(pdf, pdfDeTexto(parseFixture(xhtml)));
    const r = spawnSync(process.execPath, [join(FIX, "..", "..", "..", "scripts", "ingesta-pdf.mjs"),
      "--file", pdf, "--institucion", institucion, "--perfil", perfil,
      "--periodo", "2026-01", "--dry-run"], { encoding: "utf8" });
    return { status: r.status, salida: `${r.stdout}${r.stderr}` };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

test("§SD-LADOS-1 — CLI: con el arreglo, el dry-run extrae SÓLO la primera tabla y anuncia el cajón", () => {
  const { status, salida } = dryRunDebito(leer("estado-santander-debito-dos-tablas.xhtml"));
  assert.equal(status, 0, salida);
  assert.match(salida, /DRY-RUN — extraería 4 movimiento\(s\)/);
  assert.match(salida, /CUADRA \(4 movimientos\)/);
  assert.match(salida, /fuera del detalle cuadrable: 2 renglón/);
});

test("§SD-LADOS-2 — CLI: sin pie que cierre la tabla, la compuerta de LOS DOS LADOS rechaza antes del --dry-run", () => {
  const sinPie = leer("estado-santander-debito-dos-tablas.xhtml")
    .replace(/    <word [^\n]+ yMin="150\.000000"[^\n]+\n/g, "");
  assert.ok(!/>TOTAL</.test(sinPie), "control: el pie se quitó de verdad");
  const { status, salida } = dryRunDebito(sinPie);
  assert.equal(status, 1, salida);
  assert.match(salida, /RECHAZADO — \[composicion-no-cuadra-por-lados\]/);
  assert.doesNotMatch(salida, /DRY-RUN — extraería/, "la compuerta vive ANTES de la salida temprana");
});

test("§SD-LADOS-3 — la compuerta es SÓLO para cuentas (`activo`): una tarjeta con los lados cortos y el neto exacto no cae en ella", () => {
  const ladosCortos = leer("estado-bbva-sintetico.xhtml")
    .replace('yMin="160.000000" xMax="549.000000" yMax="169.000000">150.00<', 'yMin="160.000000" xMax="549.000000" yMax="169.000000">160.00<')
    .replace('yMin="174.000000" xMax="549.000000" yMax="183.000000">-$50.00<', 'yMin="174.000000" xMax="549.000000" yMax="183.000000">-$60.00<');
  assert.ok(ladosCortos.includes(">160.00<") && ladosCortos.includes(">-$60.00<"), "control: el pie se movió en los DOS lados");
  const { status, salida } = dryRunDebito(ladosCortos, "bbva", "bbva");
  assert.doesNotMatch(salida, /composicion-no-cuadra-por-lados/, salida);
  assert.match(salida, /DRY-RUN — extraería/, salida);
  assert.equal(status, 0, salida);
  assert.equal(PERFILES["santander-débito"].convencionSaldo, "activo");
  for (const id of ["amex", "bbva", "hsbc", "santander-crédito"]) {
    assert.notEqual(PERFILES[id].convencionSaldo, "activo", `${id} no cae en la compuerta`);
  }
});

test("§SD-5 — la silueta se ancla a la FECHA explícita, no a la firma: el folio ilegible NO pierde la fila", () => {
  // MEDIDO sobre los estados reales: en un mes la firma dominante es `TXT|NUM|TXT|IMPORTE|IMPORTE`
  // y en otro `TXT|IMPORTE|IMPORTE` — la diferencia es sólo si el OCR leyó el folio como
  // dígitos puros (`firmaFila` colapsa los TXT contiguos). Un predicado atado a la firma se
  // habría calibrado contra un mes y roto en otro, capturando MENOS filas y sin decir nada.
  const conFolioSucio = pagsDebito().map((p) => ({
    ...p,
    palabras: p.palabras.map((w) => (/^10000\d\d$/.test(w.texto) ? { ...w, texto: `O${w.texto.slice(1)}` } : w)),
  }));
  const firmas = new Set(agruparFilas(conFolioSucio[1].palabras).map((f) => firmaFila(f.map((w) => w.texto))));
  assert.ok([...firmas].some((f) => f.startsWith("TXT|IMPORTE")), "la firma cambió al ensuciar el folio");
  const r = extraerMovimientos(conFolioSucio, { periodo: "2026-01", perfil: debito() });
  assert.equal(r.filas.length, 4, "y aun así se capturan las CUATRO filas");
});

test("§SD-6 — totales: el importe se toma A LA DERECHA de su etiqueta (la portada es de DOS columnas)", () => {
  const t = extraerTotalesSantanderDebito(pagsDebito());
  assert.equal(t.verificable, true);
  assert.equal(t.saldo_anterior, 1000000);
  assert.equal(t.pagos, 550000, "depósitos");
  assert.equal(t.cargos, 350000, "retiros");
  assert.equal(t.saldo_cierre, 1200000);
  assert.equal(t.saldo_anterior + t.pagos - t.cargos, t.saldo_cierre, "la ecuación del bloque CIERRA");
  // El señuelo de la columna izquierda de la MISMA banda (SALDO PROMEDIO 7,777.77) es
  // justamente lo que devolvería "el primer importe de la fila" (el camino de bbva).
  assert.notEqual(t.saldo_anterior, 777777);
});

test("§SD-7 — los VETOS de etiqueta: `SALDO INICIAL DE …` y `SALDO FINAL DEL PERIODO ANTERIOR` no se cuelan", () => {
  // Los dos señuelos del fixture viven ARRIBA del bloque bueno y EN SU MISMA columna, así que
  // ni el orden ni la alineación los descartan: lo único que puede rechazarlos es el veto.
  // (Se comprobó saboteándolo: quitar el veto pone este test rojo.)
  const t = extraerTotalesSantanderDebito(pagsDebito());
  assert.equal(t.saldo_anterior, 1000000);
  assert.notEqual(t.saldo_anterior, 9999999, "`SALDO INICIAL` no debe matchear `SALDO INICIAL DE INVERSIÓN` por prefijo");
  assert.equal(t.saldo_cierre, 1200000);
  assert.notEqual(t.saldo_cierre, 8888888, "el CIERRE del mes no puede salir del saldo con que el mes ABRIÓ");
});

test("§SD-8 — los cuatro renglones tienen que compartir COLUMNA: un bloque desalineado NO se arma", () => {
  // El riesgo real, MEDIDO en los estados: un mismo archivo trae VARIOS bloques (la portada
  // resume más de un producto, y cada sección de detalle abre con el suyo) y sus valores NO
  // coinciden. Juntando la etiqueta de uno con el importe de otro sale una cuádrupla que no
  // existe en ninguna parte del documento — y ese saldo de cierre no se queda en el cuadre:
  // es el que se persiste como aserción del mes. Se prefiere NO-VERIFICABLE a un saldo ajeno.
  //
  // Las CUATRO etiquetas están y las cuatro traen importe: lo único que falla es la columna.
  const fila = (y, x, tokens, importe, x2) => {
    const ws = []; let cur = x;
    for (const t of tokens) { ws.push({ texto: t, x: cur, y, x2: cur + t.length * 6 }); cur += t.length * 6 + 5; }
    ws.push({ texto: importe, x: x2 - 50, y, x2 });
    return ws;
  };
  const pagina = [{ numero: 1, palabras: [
    ...fila(10, 400, ["SALDO", "INICIAL"], "10,000.00", 534),
    ...fila(25, 400, ["+", "DEPÓSITOS"], "5,500.00", 534),
    ...fila(40, 400, ["-", "RETIROS"], "3,500.00", 534),
    // El intruso: su importe SÍ va a la derecha de su etiqueta (o sea, se lee), pero cae en
    // OTRA columna. Es la forma exacta del bloque ajeno que trae el documento real.
    ...fila(55, 300, ["=", "SALDO", "FINAL"], "12,000.00", 470),
  ] }];
  const t = extraerTotalesSantanderDebito(pagina);
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "bloque-de-totales-no-formado", "las 4 etiquetas están: lo que falla es que no son un bloque");
  // Control: con el cierre EN su columna, el mismo bloque sí se lee.
  const alineado = [{ numero: 1, palabras: [
    ...pagina[0].palabras.filter((w) => w.y !== 55),
    ...fila(55, 400, ["=", "SALDO", "FINAL"], "12,000.00", 534),
  ] }];
  assert.equal(extraerTotalesSantanderDebito(alineado).saldo_cierre, 1200000);
});

test("§SD-8b — faltar una etiqueta y no formar bloque son motivos DISTINTOS", () => {
  // Daño de lectura (el OCR se comió el renglón) vs el guard mordiendo. Un motivo que no
  // distingue las dos enseña a no leerlo.
  const sinCierre = pagsDebito().map((p, i) => (i !== 0 ? p : {
    ...p, palabras: p.palabras.filter((w) => w.texto !== "12,000.00" && w.texto !== "88,888.88"),
  }));
  const t = extraerTotalesSantanderDebito(sinCierre);
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "totales-incompletos");
  assert.deepEqual(t.faltantes, ["saldo_cierre"], "y DICE cuál falta");
});

test("§SD-9 — el CUADRE contra los totales del propio estado corre y da verde en el fixture", () => {
  const pgs = pagsDebito();
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: debito() });
  const t = extraerTotales(pgs, debito());
  const v = verificarContraTotales(r.filas, t, 0);
  assert.equal(v.verificable, true, "el perfil declara su bloque de totales: hay juez");
  assert.equal(v.ok, true);
  assert.equal(v.n, 4);
  // Y muerde: si un retiro entrara como depósito, el cuadre se pone rojo.
  const conSignoRoto = r.filas.map((f, i) => (i === 1 ? { ...f, monto_centavos: -f.monto_centavos } : f));
  assert.equal(verificarContraTotales(conSignoRoto, t, 0).ok, false, "un signo invertido NO puede reportar verde");
});

test("§SD-9b — una fila con importe en las DOS columnas de movimiento es AMBIGUA: se omite, no se elige una", () => {
  // No es hipotético: MEDIDO sobre los 14 estados, pasa en 1 de 267 filas fechadas. Elegir
  // una de las dos columnas ahí sería inventar la dirección del dinero en esa fila; el
  // documento no la dice. Se omite (queda en `omitidas`, contada) y el cuadre lo va a notar.
  const pgs = pagsDebito();
  const conAmbas = [pgs[0], { ...pgs[1], palabras: [
    ...pgs[1].palabras,
    // un segundo importe en la columna de RETIRO, en la banda de la primera fila-movimiento
    { texto: "999.00", x: 455, y: 80, x2: 500 },
  ] }];
  const r = extraerMovimientos(conAmbas, { periodo: "2026-01", perfil: debito() });
  assert.equal(r.filas.length, 3, "la fila ambigua NO entra");
  assert.equal(r.omitidas.length, 1, "y NO desaparece: queda contada");
  assert.equal(r.meta.conteo_consistente, true, "incluidas + omitidas === candidatas");
});

test("§SD-10 — `columnaDeImporte` compara las TRES columnas: el saldo corrido jamás se hace pasar por retiro", () => {
  const c = { deposito: 413, retiro: 475, saldo: 550 };
  assert.equal(columnaDeImporte(430, c), "deposito");
  assert.equal(columnaDeImporte(500, c), "retiro");
  assert.equal(columnaDeImporte(580, c), "saldo", "el vecino del saldo es RETIRO: con un umbral de dos caería ahí");
});

test("§SD-10b — una fila PERDIDA conserva token y dirección sólo si la columna es inequívoca", () => {
  const c = { deposito: 430, retiro: 500, saldo: 580 };
  const w = (texto, x2) => ({ texto, x2 });
  assert.deepEqual(
    importeNoParseableSantanderDebito([w("DESCRIPCION", 280), w("2,3OO.OO", 500), w("11,500.00", 580)], c),
    { direccion: "cargo", texto: "2,3OO.OO" },
  );
  assert.deepEqual(
    importeNoParseableSantanderDebito([w("5,OOO.OO", 430), w("15,000.00", 580)], c),
    { direccion: "abono", texto: "5,OOO.OO" },
  );
  assert.equal(
    importeNoParseableSantanderDebito([w("5,OOO.OO", 430), w("2,3OO.OO", 500), w("12,000.00", 580)], c),
    null,
    "dos columnas dañadas no permiten elegir una dirección",
  );
});

test("§SD-11 — el perfil sigue sin fingir lo que no midió: ni corte, ni tasa, ni pago mínimo, ni MSI", () => {
  const d = debito();
  for (const campo of ["tasa", "pago", "msi", "limite", "tablaResumen", "tolerancia_centavos"]) {
    assert.equal(campo in d, false, `una cuenta de débito no tiene ${campo}: ausente, no en cero`);
  }
  assert.equal(d.corte, null, "la fecha viene explícita en la fila: el corte no participa");
});

test("§SD-12 — los lectores reciben (tokens, palabras, ctx) y los perfiles viejos NO cambian", () => {
  // Los hooks de bbva/amex/generico están declarados `(tokens)`; JS ignora los argumentos de
  // más. Este test fija que agregarlos no movió una sola fila de los perfiles de crédito.
  const bbva = extraerMovimientos(parsePaginas(leer("estado-bbva-sintetico.xhtml")), { periodo: "2026-08", perfil: PERFILES.bbva });
  assert.equal(bbva.ok, true);
  assert.equal(bbva.filas.length, 3);
  assert.equal(PERFILES.bbva.leerFecha.length, 1, "bbva sigue declarando UN parámetro");
  assert.equal(typeof PERFILES.bbva.calibrar, "undefined", "y no estrena una calibración que no necesita");
});

// ── SPEC-F2§H1 — LAS DOS LECTURAS DE santander-débito (recibo 0120) ─────────────────────────
test("§SD-13 — la banda del bloque se DERIVA de sus cuatro renglones, no de una `y`", () => {
  const bandas = bandaDelBloqueSantanderDebito(pagsDebito());
  assert.equal(bandas.length, 1, "el bloque forma en UNA página");
  const [b] = bandas;
  // Cubre los cuatro renglones del bloque y sólo ésos. Si se pasara, arrastraría filas vecinas
  // a leerse con la segmentación equivocada; si se quedara corta, dejaría en el fondo una copia
  // del renglón que la región vino a reemplazar y ese renglón entraría dos veces.
  const t = extraerTotalesSantanderDebito(pagsDebito());
  assert.equal(t.verificable, true, "el fixture forma bloque (si no, esta prueba no prueba nada)");
  assert.ok(b.y1 - b.y0 > 2 * MARGEN_BANDA_BLOQUE, "la banda tiene que cubrir renglones, no un punto");
  // Y es la banda del BLOQUE: mover el documento mueve la banda. Una `y` fija no se movería.
  const corridas = pagsDebito().map((p) => ({ ...p, palabras: p.palabras.map((w) => ({ ...w, y: w.y + 100 })) }));
  assert.deepEqual(bandaDelBloqueSantanderDebito(corridas), [{ numero: b.numero, y0: b.y0 + 100, y1: b.y1 + 100 }]);
});

test("§SD-14 — sin bloque NO hay banda: la región no aporta y el fallo es el de siempre", () => {
  // Fail-closed SIN motivo nuevo: quien rechaza sigue siendo `extraerTotalesSantanderDebito`,
  // por su nombre. Inventar un motivo acá sería nombrar dos veces la misma falla.
  const sinCierre = pagsDebito().map((p) => ({
    ...p, palabras: p.palabras.filter((w) => !(w.texto === "12,000.00")),
  }));
  assert.deepEqual(bandaDelBloqueSantanderDebito(sinCierre), []);
  assert.equal(extraerTotalesSantanderDebito(sinCierre).verificable, false);
});

test("§SD-15 — el MARGEN cubre la DERIVA medida entre las dos lecturas (1.7 pt), o el renglón entra dos veces", () => {
  // MEDIDO sobre los 10 estados reales, comparando la banda del bloque entre las dos lecturas
  // del MISMO raster: y0 no se movió y y1 derivó 1.7 pt. El margen tiene que cubrirla, porque
  // la banda sale de la lectura de la REGIÓN: si no la cubriera, la copia que el FONDO tiene
  // del mismo renglón quedaría fuera de la banda y sobreviviría a la combinación.
  const DERIVA_MEDIDA = 1.7;
  assert.ok(MARGEN_BANDA_BLOQUE > DERIVA_MEDIDA,
    `el margen (${MARGEN_BANDA_BLOQUE}) tiene que cubrir la deriva medida (${DERIVA_MEDIDA} pt)`);
  const region = pagsDebito();
  const [b] = bandaDelBloqueSantanderDebito(region);
  const pg = region.find((p) => p.numero === b.numero);
  const ultima = Math.max(...pg.palabras.filter((w) => w.y >= b.y0 && w.y <= b.y1).map((w) => w.y));
  // El fondo trae SU copia del último renglón del bloque, derivada lo que se midió.
  const fondo = region.map((p) => (p.numero !== b.numero ? p : {
    ...p, palabras: [...p.palabras,
      { x: 48, y: ultima + DERIVA_MEDIDA, x2: 120, texto: "SALDO" },
      { x: 483, y: ultima + DERIVA_MEDIDA, x2: 534, texto: "9,999.99" }],
  }));
  const combinadas = combinarPorRegion(fondo, [{ ...b, palabras: pg.palabras }]);
  assert.equal(combinadas.flatMap((p) => p.palabras).filter((w) => w.texto === "9,999.99").length, 0,
    "la copia derivada del fondo sobrevivió: el margen no cubre la deriva y el renglón entra dos veces");
});

test("§SD-16 — LA COMBINACIÓN da lo que ninguna lectura da sola", () => {
  // Simula las dos lecturas del MISMO raster con el defecto MEDIDO en 2 de los 10 estados: el
  // FONDO (psm 6) lee el detalle pero pierde el IMPORTE del `SALDO FINAL` —la etiqueta aparece,
  // el número no parsea— y la REGIÓN (psm 11) tiene el bloque entero pero se come una fila del
  // detalle. Ninguna de las dos sirve sola.
  const region = pagsDebito();
  const [b] = bandaDelBloqueSantanderDebito(region);
  const filaDetalle = [
    { x: 48, y: 700, x2: 100, texto: "09-ENE-2026" },
    { x: 105, y: 700, x2: 130, texto: "9911" },
    { x: 135, y: 700, x2: 250, texto: "COMERCIO" },
    { x: 400, y: 700, x2: 440, texto: "777.00" },
    { x: 483, y: 700, x2: 534, texto: "1,000.00" },
  ];
  const paginaDetalle = region[region.length - 1].numero;
  const fondo = region.map((p) => ({
    ...p,
    // el fondo pierde el importe del cierre (dentro de la banda) y gana la fila del detalle
    palabras: [
      ...p.palabras.filter((w) => !(w.texto === "12,000.00" && w.y >= b.y0 && w.y <= b.y1)),
      ...(p.numero === paginaDetalle ? filaDetalle : []),
    ],
  }));
  assert.equal(extraerTotalesSantanderDebito(fondo).verificable, false, "el fondo solo NO arma el bloque");
  const enRegion = region.flatMap((p) => agruparFilas(p.palabras))
    .filter((f) => debito().esMovimiento(f.map((w) => w.texto))).length;

  const bandas = bandaDelBloqueSantanderDebito(region)
    .map((x) => ({ ...x, palabras: region.find((p) => p.numero === x.numero).palabras }));
  const combinadas = combinarPorRegion(fondo, bandas);
  const t = extraerTotalesSantanderDebito(combinadas);
  assert.equal(t.verificable, true, `la combinación tiene que armar el bloque; motivo=${t.motivo}`);
  assert.equal(t.saldo_cierre, 1200000, "y con el valor que sólo la REGIÓN traía");
  // Y la fila del detalle (FUERA de la banda) SOBREVIVE: ése es el punto entero. Con una sola
  // lectura hay que elegir cuál de las dos cosas se pierde; acá no se pierde ninguna.
  const enCombinadas = combinadas.flatMap((p) => agruparFilas(p.palabras))
    .filter((f) => debito().esMovimiento(f.map((w) => w.texto))).length;
  assert.equal(enCombinadas, enRegion + 1, "la fila que sólo el FONDO traía tiene que sobrevivir");
});

test("§SD-17 — el perfil DECLARA sus dos lecturas, y la banda es la función compartida", () => {
  const l = debito().lecturaOcr;
  assert.equal(l.fondo.psm, "6", "el fondo se queda con la lectura de siempre: lee el detalle");
  assert.equal(l.regiones.length, 1);
  assert.equal(l.regiones[0].lectura.psm, "11", "la región del bloque pide la segmentación que lo arma");
  // La banda del perfil y la del extractor salen de la MISMA definición de dónde está el
  // bloque. Y no alcanza con que coincidan sobre el fixture —una banda escrita a mano que
  // acierte estos números pasaría igual—: se comprueba que RESPONDA AL DOCUMENTO.
  assert.deepEqual(l.regiones[0].banda(pagsDebito()), bandaDelBloqueSantanderDebito(pagsDebito()));
  const corridas = pagsDebito().map((p) => ({ ...p, palabras: p.palabras.map((w) => ({ ...w, y: w.y + 100 })) }));
  assert.deepEqual(l.regiones[0].banda(corridas), bandaDelBloqueSantanderDebito(corridas));
  assert.notDeepEqual(l.regiones[0].banda(corridas), l.regiones[0].banda(pagsDebito()),
    "la banda del perfil no se movió con el documento: es una constante, no el bloque");
});

// ─── SPEC-F2§SD1 — EL IMPORTE DEL BLOQUE QUE EL OCR PARTIÓ ────────────────────────────────────
// El recibo 0113 §5 midió la causa de los `bloque-de-totales-no-formado` del débito: «daño de OCR
// en UN renglón del bloque — `= SALDO FINAL` PARTIDO en dos tokens que ya no son un importe».
// `estado-santander-debito-bloque-partido.xhtml` es el fixture sano con esa forma y nada más.
const pagsPartido = () => parsePaginas(leer("estado-santander-debito-bloque-partido.xhtml"));

test("§SD-18 — el importe PARTIDO por el OCR se recompone, y el mes pasa de RECHAZADO a CUADRAR", () => {
  // EL ANTES, en el mismo test para que no haya que creerlo: sin la recomposición el bloque no se
  // forma. Se mide con el lector de siempre (`recomponer` apagado es el camino por default de
  // `importePartidoEnTokens`: con un importe legible delante devuelve null).
  const pgs = pagsPartido();
  const cierre = agruparFilas(pgs[0].palabras).find((f) => f.some((w) => w.texto === "12,000."));
  assert.ok(cierre, "el fixture TRAE el importe partido (si no, este test no prueba nada)");
  assert.equal(cierre.filter((w) => formaToken(w.texto) === "IMPORTE").length, 0,
    "y ninguna de las dos piezas es un IMPORTE para el juez del repo: por eso el lector las saltaba");

  const t = extraerTotalesSantanderDebito(pgs);
  assert.equal(t.verificable, true, `debería formar bloque; motivo=${t.motivo}`);
  assert.equal(t.saldo_cierre, 1200000, "el número estaba impreso entero: 12,000. + 00");
  assert.equal(t.bloque_via, "recompuesto", "y la PROCEDENCIA viaja: no se identificó por la columna sola");
  assert.deepEqual(t.bloque_recompuestos, ["saldo_cierre"], "y dice QUÉ campo hubo que unir");
  // Hasta el CUADRE, que es el juez de verdad: el documento siempre estuvo bien.
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: debito() });
  const v = verificarContraTotales(r.filas, extraerTotales(pgs, debito()), 0);
  assert.equal(v.ok, true, "el mes CUADRA exacto contra los totales de su propio bloque");
  assert.equal(v.n, 4);
});

test("§SD-19 — la recomposición NO se come un importe legible: el CONTEO antes del monto no se pega", () => {
  // El final que este guard evita, y es el único motivo por el que no hace falta una holgura en
  // puntos entre las piezas: `DEPÓSITOS 3 5,500.00` uniría `3` + `5,500.00` = `35,500.00`, un
  // importe perfectamente válido, seis veces más grande y falso. Y no cae por la ecuación: con el
  // resto del bloque acomodado, un número inventado puede cerrarla.
  assert.equal(importePartidoEnTokens([
    { texto: "3", x: 400, x2: 406 }, { texto: "5,500.00", x: 489, x2: 534 },
  ]), null, "hay un importe legible: no hay nada partido que recomponer");
  // Y el caso que importa: el bloque tiene conteos Y el cierre partido, así que el PASE 2 corre
  // de verdad sobre esas filas. El conteo NO se pega y el cierre SÍ se une.
  const fila = (y, toks, ultimoX2) => {
    const ws = []; let cur = 400;
    for (const t of toks) { ws.push({ texto: t, x: cur, y, x2: cur + t.length * 6 }); cur += t.length * 6 + 5; }
    const u = ws[ws.length - 1];
    u.x = ultimoX2 - (u.x2 - u.x); u.x2 = ultimoX2;
    return ws;
  };
  const pagina = [{ numero: 1, palabras: [
    ...fila(10, ["SALDO", "INICIAL", "10,000.00"], 534),
    ...fila(25, ["+", "DEPÓSITOS", "3", "5,500.00"], 534),
    ...fila(40, ["-", "RETIROS", "2", "3,500.00"], 534),
    ...fila(55, ["=", "SALDO", "FINAL", "12,000."], 522.8),
    { texto: "00", x: 522.8, y: 55, x2: 534 },
  ] }];
  const t = extraerTotalesSantanderDebito(pagina);
  assert.equal(t.verificable, true, `debería formar bloque; motivo=${t.motivo}`);
  assert.equal(t.pagos, 550000, "el conteo `3` NO se pegó al importe de los depósitos");
  assert.equal(t.cargos, 350000, "ni el `2` al de los retiros");
  assert.equal(t.saldo_cierre, 1200000, "y el cierre partido sí se unió");
  assert.deepEqual(t.bloque_recompuestos, ["saldo_cierre"]);
});

test("§SD-20 — quien AUTORIZA la recomposición es la ECUACIÓN del propio bloque, EXACTA", () => {
  // Un pedazo unido de cualquier manera no entra por parecer un importe: el documento tiene que
  // corroborarlo. Acá el bloque queda `10,000 + 5,501 − 3,500 ≠ 12,000` y la unión se RECHAZA con
  // su propio motivo — no se acepta con residuo, y no se lee `tolerancia_centavos` de ningún lado.
  const pgs = pagsPartido().map((p, i) => (i !== 0 ? p : {
    ...p, palabras: p.palabras.map((w) => (w.texto === "5,500.00" ? { ...w, texto: "5,501.00" } : w)),
  }));
  const t = extraerTotalesSantanderDebito(pgs);
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "bloque-recompuesto-sin-ecuacion");
  // Control: con la ecuación intacta, el MISMO documento sí se lee (si no, el test de arriba
  // podría estar pasando por cualquier otra razón).
  assert.equal(extraerTotalesSantanderDebito(pagsPartido()).saldo_cierre, 1200000);
});

test("§SD-21 — un DÍGITO leído como letra NO se recompone: se rechaza NOMBRANDO el campo ilegible", () => {
  // La otra mitad del daño que 0113 §5 midió (`- RETIROS` ilegible). Acá el documento NO dice qué
  // dígito era, y adivinarlo es lo que este repo no hace. Lo que cambia es el MOTIVO: `el importe
  // está impreso y no se pudo leer` no es `el documento no entregó totales` — la distinción es la
  // misma que `ciego`/`vacia`, y con el motivo viejo el CLI mandaba a revisar el --file, que es el
  // correcto (el desvío del recibo 0121).
  const pgs = pagsDebito().map((p, i) => (i !== 0 ? p : {
    ...p, palabras: p.palabras.map((w) => (w.texto === "12,000.00" ? { ...w, texto: "12,0OO.OO" } : w)),
  }));
  const t = extraerTotalesSantanderDebito(pgs);
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "importe-del-bloque-ilegible");
  assert.deepEqual(t.ilegibles, ["saldo_cierre"], "y DICE cuál");
  // Y NO se confunde con la ausencia: quitar el token entero sigue dando `totales-incompletos`
  // (§SD-8b), porque ahí no hay nada impreso que no se haya podido leer.
  const sinToken = pagsDebito().map((p, i) => (i !== 0 ? p : {
    ...p, palabras: p.palabras.filter((w) => w.texto !== "12,000.00" && w.texto !== "88,888.88"),
  }));
  assert.equal(extraerTotalesSantanderDebito(sinToken).motivo, "totales-incompletos");
});

test("§SD-22 — el pase de recomposición sólo ocupa el hueco: un bloque que YA se formaba no se mueve", () => {
  // La doctrina de ORDEN de §B11-EST/§B11-GEO, acá medida: sobre el fixture sano el camino es el de
  // SIEMPRE (`columna`), con los mismos cuatro valores. Si el pase 2 pudiera adelantarse, estaría
  // re-decidiendo lo que el pase 1 ya decidió y por otro camino.
  const t = extraerTotalesSantanderDebito(pagsDebito());
  assert.equal(t.bloque_via, "columna");
  assert.equal(t.bloque_recompuestos, undefined, "no hubo nada que unir, así que no se anuncia nada");
  assert.deepEqual(
    [t.saldo_anterior, t.pagos, t.cargos, t.saldo_cierre], [1000000, 550000, 350000, 1200000]);
  // Y las DOS condiciones del bloque siguen enteras para una cuádrupla recompuesta: el borde
  // DERECHO del número no se mueve porque el OCR lo haya cortado por dentro, así que la
  // desalineación sigue rechazando (§SD-8) aunque haya una pieza unida.
  const desalineado = pagsPartido().map((p, i) => (i !== 0 ? p : {
    ...p,
    palabras: p.palabras.map((w) => (w.y === 135 && (w.texto === "12,000." || w.texto === "00")
      ? { ...w, x: w.x - 20, x2: w.x2 - 20 } : w)),
  }));
  assert.equal(extraerTotalesSantanderDebito(desalineado).motivo, "bloque-de-totales-no-formado");
});

test("§SD-23 — SINTAXIS: no se negocia tolerancia, la ecuación NO se re-escribe, y el CLI lo DICE", () => {
  // Se mide por sintaxis porque son propiedades del ARCHIVO, no de una corrida: un mecanismo que
  // PROPONE una lectura no puede además relajar al juez que la verifica (el mismo control que
  // `correccion-fila` y `fila-reconstruida`).
  const src = readFileSync(new URL("./pdf-estado/santander-debito.mjs", import.meta.url), "utf8");
  assert.match(src, /ECUACIONES\.activo\.residuo\(valores\) !== 0/,
    "la ecuación sale de ECUACIONES (una sola definición) y se exige EXACTA: 0 centavos");
  const pase = src.slice(src.indexOf("function buscarBloqueDebito"), src.indexOf("function etiquetaConImporteIlegible"));
  assert.ok(pase.length > 200, "el corte encontró el pase (si no, lo de abajo no mide nada)");
  // Sin los comentarios: el pase DICE que no lee ninguna tolerancia, y esto mide que no la lea.
  assert.ok(!/tolerancia/.test(pase.replace(/\/\/.*$/gm, "")), "el pase no lee la tolerancia de ningún perfil");
  // Y el CLI: el camino se ANUNCIA (una lectura distinta que nadie eligió no existe en este repo)
  // y el saldo NO nace verificado sobre un bloque que hubo que armar.
  const cli = readFileSync(new URL("../ingesta-pdf.mjs", import.meta.url), "utf8");
  // El anuncio tiene que estar GUARDADO por el camino, no sólo existir en el archivo: el
  // corto-circuito de abajo menciona la misma condición, así que buscarla suelta no distingue
  // "se anuncia" de "hay una línea que la nombra".
  assert.match(cli, /if \(totales\?\.bloque_via === "recompuesto"\) \{\s*\n\s*console\.error\(`\s+bloque de totales: identificado con /,
    "el CLI ANUNCIA el camino del bloque");
  assert.match(cli, /motivo: "bloque-de-totales-recompuesto"/, "…y corto-circuita la auto-verificación");
  assert.match(cli, /"bloque-de-totales-recompuesto": "un importe del BLOQUE/, "…con su glosa: un kebab sin glosa enseña a ignorar la línea");
});
