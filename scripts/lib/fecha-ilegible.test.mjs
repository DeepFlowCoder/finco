// tanda: rapida
// fecha-ilegible.test — SPEC-F2§B11-FNL (recibo 0225): en `santander-crédito`, una fila del
// detalle cuya FECHA llegó dañada por el OCR dejaba de existir EN SILENCIO —ni candidata, ni
// omitida, ni perdida—. Desde acá sale OMITIDA `fecha-no-legible`, nombrada por su ref, y NADA
// MÁS: ni una clase, ni una fila, ni una suma, ni un veredicto cambia.
//
// Y EL TEXTO DEL OCR NO DECIDE LA CLASE (decisión 2026-10-04): un `-` (o el `||` que el OCR lee en
// la celda del signo) NO convierte un cargo en crédito. Un crédito sin ancla sale cargo y el CUADRE
// lo rechaza, ruidoso: fail-closed, sin adivinar. ENMIENDA §B11-SIGNO (recibo 0239): desde ahí el
// signo SÍ cuenta, pero leído del SELLO que el archivo coloca en la celda (capa estructural, exacto),
// jamás de un token de OCR — y eso es lo que este test sigue fijando: acá no hay sellos.
//
// Material 100% SINTÉTICO: `estado-santander-credito-fecha-ilegible.xhtml` es la copia exacta del
// sintético bueno con las dos fechas del PAGO dañadas en las dos FORMAS medidas. Ni un documento ni
// un monto real.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  parsePaginas, PERFILES, agruparFilas, extraerMovimientos, extraerTotales, verificarContraTotales,
  formaDeFechaIlegible, filaConFechaIlegibleSantanderCredito,
} from "./pdf-estado.mjs";
import { subChequeoComposicion } from "./movimientos-composicion.mjs";
import { sondearEstado } from "./sondeo-credito.mjs";
import { lineasDeDetalleManual } from "./correccion-manual.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";

const FIX = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "tests", "fixtures", "pdf-estado");
const pags = (n) => parsePaginas(readFileSync(join(FIX, n), "utf8"));
const perfil = PERFILES["santander-crédito"];
const ILEGIBLE = "estado-santander-credito-fecha-ilegible.xhtml";
const BUENO = "estado-santander-credito-sintetico.xhtml";
// El mismo perfil SIN el hook: lo que el extractor hacía antes, para medir que lo único que cambia
// es lo que se nombra.
const { filaConFechaIlegible: _hook, ...perfilSinHook } = perfil;
const extraer = (p, pf = perfil) => extraerMovimientos(p, { periodo: "2026-01", perfil: pf });

/** La ref (`p2:7`) del renglón que contiene `palabra`, en el documento. */
function refDe(paginas, palabra) {
  for (const pg of paginas) {
    const filas = agruparFilas(pg.palabras);
    const i = filas.findIndex((f) => f.some((w) => w.texto === palabra));
    if (i >= 0) return `p${pg.numero}:${i + 1}`;
  }
  return null;
}

test("FNL · la FORMA de una fecha dañada: tres partes con guion, un dígito en el día, el año con dígitos — y que el lector NO lea", () => {
  for (const t of [
    "2o-ENE-2026", //  una letra donde va un dígito del día (la forma medida `9a-AAA-9999`)
    "|21-ENE-2026", // una raya de la tabla pegada como `|` (la forma medida `|99-AAA-9999`)
    "109-ENE-2026", // tres dígitos donde caben dos (medida `999-AAA-9999`)
    "05-EN3-2026", //  el mes con un glifo que el mapa cerrado de homoglifos no traduce
    "05-ENE-20266", // un dígito de más en el año (medido en la fecha de aplicación)
  ]) assert.equal(formaDeFechaIlegible(t), true, t);
  for (const t of [
    "05-ENE-2026", "5-ene-2026", "[05-ENE-2026", // LEGIBLES: ésas las lee el lector, no son daño
    "05-МАR-2026", //   homoglifos cirílicos en el mes: el lector ya los traduce ⇒ legible
    "ab-cde-fghi", //   sin un dígito: no tiene forma de fecha
    "05/01/2026", //    otra forma: este emisor imprime guiones
    "05-ENE", "05-ENE-26", "--", "PAGO", "1,234.56", "", null, undefined,
  ]) assert.equal(formaDeFechaIlegible(t), false, String(t));
});

test("FNL · la FILA: forma de movimiento SALVO la fecha, y disjunta de `esMovimiento` por construcción", () => {
  const fila = ["2o-ENE-2026", "|21-ENE-2026", "PAGO", "POR", "TRANSFERENCIA", "4,000.00"];
  assert.equal(filaConFechaIlegibleSantanderCredito(fila, perfil.minTokens), true);
  assert.equal(perfil.esMovimiento(fila), false, "la silueta de siempre no la captura");
  // con la fecha legible es de `esMovimiento`, jamás de las dos
  const legible = ["20-ENE-2026", "21-ENE-2026", "PAGO", "POR", "TRANSFERENCIA", "4,000.00"];
  assert.equal(perfil.esMovimiento(legible), true);
  assert.equal(filaConFechaIlegibleSantanderCredito(legible, perfil.minTokens), false);
  // lo que NO es una fila de movimiento, aunque abra con una fecha dañada
  assert.equal(filaConFechaIlegibleSantanderCredito(["2o-ENE-2026", "PAGO", "POR", "TRANSFERENCIA"], 3), false, "sin importe al cierre");
  assert.equal(filaConFechaIlegibleSantanderCredito(["2o-ENE-2026", "|21-ENE-2026", "|", "4,000.00"], 3), false, "sin una palabra de descripción");
  assert.equal(filaConFechaIlegibleSantanderCredito(["2o-ENE-2026", "4,000.00"], 3), false, "menos tokens que la silueta");
  assert.equal(filaConFechaIlegibleSantanderCredito(["TOTAL", "DE", "CARGOS", "4,000.00"], 3), false, "no abre con una fecha");
});

test("FNL · ANTES el pago con la fecha dañada DESAPARECÍA en silencio; DESPUÉS sale OMITIDO `fecha-no-legible`, con su ref", () => {
  const p = pags(ILEGIBLE);
  const ref = refDe(p, "TRANSFERENCIA");
  assert.ok(ref, "la fixture trae la fila");
  const antes = extraer(p, perfilSinHook);
  assert.ok(!antes.omitidas.some((o) => o.fila === ref), "el instrumento de antes: ni rastro de la fila");
  const r = extraer(p);
  assert.equal(r.ok, true);
  assert.deepEqual(r.omitidas.filter((o) => o.fila === ref), [{ fila: ref, motivo: "fecha-no-legible" }]);
  assert.equal(r.meta.candidatas, antes.meta.candidatas + 1, "es una candidata más: la que se perdía");
  assert.equal(r.meta.conteo_consistente, true, "el invariante de conteo sigue cerrando");
});

test("FNL · NADA MÁS cambia: mismas filas, mismas clases, misma Σ, mismo veredicto (el mes sigue rechazado)", () => {
  const p = pags(ILEGIBLE);
  const antes = extraer(p, perfilSinHook);
  const r = extraer(p);
  assert.deepEqual(r.filas, antes.filas);
  assert.deepEqual(r.meta.composicion, antes.meta.composicion);
  assert.deepEqual(Object.keys(r.meta.composicion.porClase), ["transaccion-comun"], "el pago NO entra por ningún lado");
  const tot = extraerTotales(p, perfil);
  const ver = verificarContraTotales(r.filas, tot, 0);
  assert.deepEqual([ver.verificable, ver.ok, ver.direccion], [true, false, "falta"]);
  assert.deepEqual(subChequeoComposicion(r.filas, tot), { cargosDetalle_vs_nuevosCargos: "cuadra", pagosDetalle_vs_pagosResumen: "falta" });
  assert.deepEqual(verificarContraTotales(antes.filas, tot, 0), ver);
});

test("FNL · IDENTIDAD sobre todo el material de `santander-crédito`: donde no hay fecha dañada, la salida es byte a byte la de antes", () => {
  const fixtures = readdirSync(FIX).filter((n) => /^estado-santander-credito-.*\.xhtml$/.test(n) && n !== ILEGIBLE);
  assert.ok(fixtures.length >= 10, `material suficiente (${fixtures.length})`);
  for (const n of fixtures) {
    const p = pags(n);
    assert.deepEqual(extraer(p), extraer(p, perfilSinHook), n);
  }
});

test("FNL · fuera del ALCANCE no cuenta: una fecha dañada en la sección A MESES (después del pie) sigue sin ser candidata", () => {
  const p = pags(BUENO);
  // la primera fila de la sección a meses, con la fecha de operación dañada
  const w = p.flatMap((pg) => pg.palabras).find((x) => x.texto === "02-ENE-2026");
  assert.ok(w, "la fixture trae la sección a meses");
  w.texto = "0z-ENE-2026";
  const r = extraer(p);
  assert.ok(!r.omitidas.some((o) => o.motivo === "fecha-no-legible"));
  assert.deepEqual(r, extraer(p, perfilSinHook));
});

test("FNL · la clase NO la decide el TEXTO del OCR: un crédito SIN ancla con un `-` (o el `||` del OCR) leído en la celda del signo sale CARGO, y el CUADRE lo rechaza", () => {
  for (const glifo of ["-", "||"]) {
    const p = pags(BUENO);
    const pg = p.find((x) => x.palabras.some((w) => w.texto === "TRANSFERENCIA"));
    const fila = pg.palabras.filter((w) => w.y === pg.palabras.find((x) => x.texto === "TRANSFERENCIA").y);
    // la descripción pasa a ser la de un COMERCIO (sin ancla de crédito) y aparece el glifo del signo
    const nuevos = { PAGO: "TIENDA", POR: "SINTETICA", TRANSFERENCIA: "CUATRO" };
    for (const w of fila) if (nuevos[w.texto]) w.texto = nuevos[w.texto];
    const imp = fila.find((w) => w.texto === "4,000.00");
    pg.palabras.push({ ...imp, texto: glifo, x: 492, x2: 505 });
    const r = extraer(p);
    assert.equal(r.ok, true);
    const f = r.filas.find((x) => /CUATRO/.test(x.descripcion));
    assert.ok(f, `la fila se captura (${glifo})`);
    assert.equal(f.clase, "transaccion-comun", `sin ancla es CARGO aunque traiga '${glifo}'`);
    assert.ok(f.monto_centavos < 0);
    const tot = extraerTotales(p, perfil);
    const ver = verificarContraTotales(r.filas, tot, 0);
    assert.deepEqual([ver.verificable, ver.ok], [true, false], "el mes NO entra: fail-closed, ruidoso");
    assert.deepEqual(subChequeoComposicion(r.filas, tot), { cargosDetalle_vs_nuevosCargos: "sobra", pagosDetalle_vs_pagosResumen: "falta" });
  }
});

test("FNL · LISTA CERRADA: sólo `santander-crédito` declara el hook", () => {
  const conHook = Object.values(PERFILES).filter((p) => typeof p.filaConFechaIlegible === "function").map((p) => p.id);
  assert.deepEqual(conHook, ["santander-crédito"]);
});

test("FNL · el SONDEO cuenta la misma candidata: su cruce contra el extractor sigue cerrando", () => {
  const c = sondearEstado(pags(ILEGIBLE), { perfil });
  assert.equal(c.cruce.coincide, true, `sondeo ${c.cruce.candidatas_sondeo} vs extractor ${c.cruce.candidatas_extractor}`);
});

test("FNL · el CARRIL MANUAL la ve: la fila omitida sale nombrada en la vista del capitán", () => {
  const p = pags(ILEGIBLE);
  const r = extraer(p);
  const ref = refDe(p, "TRANSFERENCIA");
  const lineas = lineasDeDetalleManual({ filas: r.filas, omitidas: r.omitidas });
  assert.ok(lineas.some((l) => l.includes(ref) && l.includes("[fecha-no-legible]")), lineas.join("\n"));
});

// ── EL CLI LO DICE: la cadena real (fixture → PDF con capa de texto → ingesta-pdf --dry-run) ──
const CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "ingesta-pdf.mjs");
function dryRun(n) {
  const tmp = mkdtempSync(join(tmpdir(), "santander-credito-fecha-ilegible-"));
  try {
    const pdf = join(tmp, "estado.pdf");
    writeFileSync(pdf, pdfDeTexto(parseFixture(readFileSync(join(FIX, n), "utf8"))));
    const r = spawnSync(process.execPath, [CLI, "--file", pdf, "--institucion", "santander/Fiesta Rewards",
      "--periodo", "2026-01", "--db", join(tmp, "ledger.sqlite"), "--dry-run"], { encoding: "utf8" });
    return `${r.stdout}${r.stderr}`;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

test("FNL · CLI --dry-run: la fila omitida se ANUNCIA con su ref y la puerta del capitán; el veredicto es el de siempre", () => {
  const salida = dryRun(ILEGIBLE);
  const ref = refDe(pags(ILEGIBLE), "TRANSFERENCIA");
  assert.match(salida, new RegExp(`fecha ilegible: 1 fila\\(s\\) .*\\[fecha-no-legible\\] \\(${ref}\\)`));
  assert.match(salida, /sh ops\/dev\/corregir\.sh manual <emisor> 2026-01 {2}\(causa fila-ausente\)/);
  assert.match(salida, /extraería 3 movimiento/);
  assert.match(salida, /verificarContraTotales: DESCUADRE \(dirección=falta\)/);
});

test("FNL · CLI --dry-run: sin fechas dañadas NO hay anuncio (ningún otro mes cambia de salida)", () => {
  const salida = dryRun(BUENO);
  assert.doesNotMatch(salida, /fecha ilegible:/);
  assert.match(salida, /verificarContraTotales: OK — CUADRA/);
});
