// Tests de boda-carga — node:test, sin deps, fixtures SINTÉTICAS SIEMPRE.
// Correr: node --test scripts/lib/boda-carga.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCsv } from "./csv-parse.mjs";
import { plazoAFecha, restanteACentavos, prepararCarga, diagnosticarEncabezados } from "./boda-carga.mjs";

const EVENTO = "2026-08-22";
const HOY = "2026-08-10";

// ---------- plazoAFecha: el calendario relativo ----------

test("plazoAFecha: días, semanas y meses antes, en cifra", () => {
  assert.deepEqual(plazoAFecha("3 días antes", EVENTO), { fecha: "2026-08-19", regla: "dias-antes" });
  assert.deepEqual(plazoAFecha("1 semana antes", EVENTO), { fecha: "2026-08-15", regla: "semanas-antes" });
  assert.deepEqual(plazoAFecha("2 semanas antes", EVENTO), { fecha: "2026-08-08", regla: "semanas-antes" });
  assert.deepEqual(plazoAFecha("1 mes antes", EVENTO), { fecha: "2026-07-23", regla: "meses-antes" });
});

test("plazoAFecha: números en palabra y variantes sin acento/mayúsculas", () => {
  assert.deepEqual(plazoAFecha("una semana antes", EVENTO), { fecha: "2026-08-15", regla: "semanas-antes" });
  assert.deepEqual(plazoAFecha("DOS DIAS ANTES", EVENTO), { fecha: "2026-08-20", regla: "dias-antes" });
  assert.deepEqual(plazoAFecha("quince días antes", EVENTO), { fecha: "2026-08-07", regla: "dias-antes" });
});

test("plazoAFecha: el día del evento", () => {
  assert.equal(plazoAFecha("el día", EVENTO).regla, "dia-evento");
  assert.equal(plazoAFecha("mismo día", EVENTO).regla, "dia-evento");
  assert.equal(plazoAFecha("día del evento", EVENTO).regla, "dia-evento");
  assert.equal(plazoAFecha("el dia de la boda", EVENTO).fecha, EVENTO);
});

test("GUARD sin-parsear: lo ilegible cae al día del evento MARCADO, no se descarta ni se inventa", () => {
  const r = plazoAFecha("hablar con el contacto", EVENTO);
  assert.equal(r.regla, "sin-parsear", "el default NO se disfraza de dato");
  assert.equal(r.fecha, EVENTO, "default conservador: el día del evento");
  assert.equal(plazoAFecha("", EVENTO).regla, "sin-parsear");
  assert.equal(plazoAFecha(null, EVENTO).regla, "sin-parsear");
});

test("plazoAFecha: fechaEvento inválida REVIENTA (no devuelve algo que parezca sano)", () => {
  assert.throws(() => plazoAFecha("1 semana antes", "22/08/2026"));
  assert.throws(() => plazoAFecha("1 semana antes", null));
});

// ---------- restanteACentavos ----------

test("restanteACentavos: tolera $ y espacios; rechaza basura", () => {
  assert.equal(restanteACentavos("$1,500.00"), 150000);
  assert.equal(restanteACentavos(" 800 "), 80000);
  assert.equal(restanteACentavos("por cotizar"), null);
  assert.equal(restanteACentavos(""), null);
});

// ---------- prepararCarga ----------

const CSV_OK =
  "PROVEEDOR O SERVICIO,RESTANTE,OBSERVACIONES\n" +
  "Salón,\"$5,000.00\",1 semana antes\n" +
  "Flores,800,3 días antes\n" +
  "Fotógrafo,1200,el día del evento\n" +
  "Música,\"$2,000.00\",confirmar horario\n";

test("prepararCarga: caso feliz — columnas por NOMBRE, fechas derivadas, resumen leak-safe", () => {
  const p = prepararCarga(parseCsv(CSV_OK), { fechaEvento: EVENTO, hoy: HOY });
  assert.equal(p.ok, true);
  assert.equal(p.resumen.total, 4);
  assert.deepEqual(p.resumen.porRegla, { "semanas-antes": 1, "dias-antes": 1, "dia-evento": 1, "sin-parsear": 1 });
  assert.equal(p.resumen.sinParsear, 1);
  assert.equal(p.resumen.totalCentavos, 900000);
  assert.equal(p.filas[0].fecha_estimada, "2026-08-15");
  assert.equal(p.filas[3].regla_fecha, "sin-parsear");
});

test("GUARD encabezados: sin PROVEEDOR/RESTANTE por nombre, RECHAZA — nada de adivinar por posición", () => {
  const csv = "a,b,c\nSalón,5000,1 semana antes\n";
  const p = prepararCarga(parseCsv(csv), { fechaEvento: EVENTO, hoy: HOY });
  assert.equal(p.ok, false);
  assert.match(p.error, /encabezados-no-encontrados/);
});

test("prepararCarga: filas vacías se saltan; fila sin monto se RECHAZA con fila y motivo, sin valores", () => {
  const csv =
    "PROVEEDOR O SERVICIO,RESTANTE,OBSERVACIONES\n" +
    "Salón,5000,1 semana antes\n" +
    ",,\n" +
    "Pastel,por cotizar,2 días antes\n";
  const p = prepararCarga(parseCsv(csv), { fechaEvento: EVENTO, hoy: HOY });
  assert.equal(p.ok, true);
  assert.equal(p.resumen.total, 1);
  assert.deepEqual(p.resumen.rechazadas, [{ fila: 4, motivo: "restante-no-numerico" }]);
  assert.ok(!JSON.stringify(p.resumen).includes("cotizar"), "el resumen no transporta valores de celda");
});

test("prepararCarga: vencidas — fecha estimada anterior a hoy se CUENTA, no se esconde", () => {
  const csv =
    "PROVEEDOR O SERVICIO,RESTANTE,OBSERVACIONES\n" +
    "Anticipo,1000,2 semanas antes\n" + // 2026-08-08 < hoy 2026-08-10
    "Salón,2000,1 semana antes\n";
  const p = prepararCarga(parseCsv(csv), { fechaEvento: EVENTO, hoy: HOY });
  assert.equal(p.resumen.vencidas, 1);
});

test("prepararCarga: CSV vacío o solo header → rechazo explícito", () => {
  assert.equal(prepararCarga([], { fechaEvento: EVENTO, hoy: HOY }).ok, false);
  assert.equal(prepararCarga(parseCsv("PROVEEDOR,RESTANTE\n"), { fechaEvento: EVENTO, hoy: HOY }).ok, false);
});

// ─── GUARD FILA-TOTAL: pasó de verdad (2026-08-10) — la boda quedó contada DOBLE ───

test("GUARD fila-total: una fila TOTAL se EXCLUYE de la carga y CUADRA contra la suma", () => {
  const csv =
    "PROVEEDOR O SERVICIO,RESTANTE,OBSERVACIONES\n" +
    "Salón,5000,1 semana antes\n" +
    "Flores,3000,el día del evento\n" +
    "TOTAL,8000,\n";
  const p = prepararCarga(parseCsv(csv), { fechaEvento: EVENTO, hoy: HOY });
  assert.equal(p.ok, true);
  assert.equal(p.resumen.total, 2, "la fila TOTAL no se carga como proveedor");
  assert.equal(p.resumen.totalCentavos, 800_000, "la suma es la de las filas reales, no el doble");
  assert.equal(p.resumen.filasTotalExcluidas, 1);
  assert.equal(p.resumen.cuadre.cuadra, true);
  assert.equal(p.resumen.cuadre.fila, 4);
});

test("GUARD fila-total: variantes de nombre (Total general, SUBTOTAL, suma) también se excluyen", () => {
  const csv =
    "PROVEEDOR O SERVICIO,RESTANTE,OBSERVACIONES\n" +
    "Salón,5000,\n" +
    "Total general,5000,\n" +
    "Salón 2,7000,\n" +
    "TOTAL:,12000,\n"; // con dos puntos pegados — el formato real que se escapó el 2026-08-10
  const p = prepararCarga(parseCsv(csv), { fechaEvento: EVENTO, hoy: HOY });
  assert.equal(p.resumen.total, 2);
  assert.equal(p.resumen.filasTotalExcluidas, 2, "Total general Y TOTAL: — ambas fuera");
  // Y un proveedor que CONTIENE 'total' como parte de otra palabra NO se excluye:
  const csv2 = "PROVEEDOR O SERVICIO,RESTANTE,OBSERVACIONES\nTotalplay,500,\n";
  const p2 = prepararCarga(parseCsv(csv2), { fechaEvento: EVENTO, hoy: HOY });
  assert.equal(p2.resumen.total, 1, "Totalplay es un proveedor, no una fila de suma");
  assert.equal(p2.resumen.filasTotalExcluidas, 0);
});

test("GUARD cuadre: si la suma NO iguala el total declarado, se dice con el %", () => {
  const csv =
    "PROVEEDOR O SERVICIO,RESTANTE,OBSERVACIONES\n" +
    "Salón,5000,\n" +
    "TOTAL,10000,\n"; // declarado ≠ suma (falta una fila en el export, p.ej.)
  const p = prepararCarga(parseCsv(csv), { fechaEvento: EVENTO, hoy: HOY });
  assert.equal(p.resumen.cuadre.cuadra, false);
  assert.equal(p.resumen.cuadre.diferenciaPct, 50);
});

// ─── SPEC-ux-arreglos§B1 — encabezados-no-encontrados diagnostica en vez de callar ───

test("§B1-1: fila 1 = ,,,, con encabezados reales en fila 2 ⇒ error intacto, pistas (a) y (c) con 'fila 2'", () => {
  const csv =
    ",,,\n" +
    "PROVEEDOR O SERVICIO,RESTANTE,OBSERVACIONES\n" +
    "Salón,5000,1 semana antes\n";
  const p = prepararCarga(parseCsv(csv), { fechaEvento: EVENTO, hoy: HOY });
  assert.equal(p.ok, false);
  assert.match(p.error, /^encabezados-no-encontrados/, "el prefijo del error queda intacto (contrato)");
  const todo = p.pistas.join(" | ");
  assert.ok(/pestaña ACTIVA/.test(todo), "(a) pestaña equivocada — el caso real de los 3 intentos");
  assert.ok(/aparecen en la fila 2/.test(todo), "(c) señala la fila 2 por número");
});

test("§B1-2: encabezados ausentes de verdad (ni en filas 2–10) ⇒ pistas (b) y (d), sin (c)", () => {
  const csv =
    "col1,col2,col3\n" +
    "Proveedora del Sur,1000,nota\n" + // 'proveedor' parcial, pero NO 'restante' → no es par
    "Otro dato,2000,nota\n";
  const p = prepararCarga(parseCsv(csv), { fechaEvento: EVENTO, hoy: HOY });
  assert.equal(p.ok, false);
  const todo = p.pistas.join(" | ");
  assert.ok(/tiene 3 columna\(s\)/.test(todo), "(b) conteo de columnas");
  assert.ok(/en la fila 1 se vio/.test(todo), "(d) qué sí se vio en la fila 1");
  assert.ok(!/aparecen en la fila/.test(todo), "(c) NO dispara: ninguna fila tiene AMBAS claves");
});

test("§B1-3: CSV correcto ⇒ ok:true y CERO pistas (el camino feliz no cambia ni un byte)", () => {
  const p = prepararCarga(parseCsv(CSV_OK), { fechaEvento: EVENTO, hoy: HOY });
  assert.equal(p.ok, true);
  assert.equal(p.pistas, undefined, "el camino feliz no acarrea pistas");
});

test("§B1-4: csv-vacio (< 2 registros) conserva su error, sin pistas de encabezados que no aplican", () => {
  const p = prepararCarga(parseCsv("PROVEEDOR,RESTANTE\n"), { fechaEvento: EVENTO, hoy: HOY });
  assert.equal(p.ok, false);
  assert.match(p.error, /^csv-vacio/);
  assert.equal(p.pistas, undefined, "csv-vacio no es un problema de encabezados");
});

test("§B1: diagnosticarEncabezados es pura y testeable sola — (d) enmascara lo que no es etiqueta", () => {
  const pistas = diagnosticarEncabezados([["PROVEEDOR", "1500", "OBSERVACIONES"]]);
  const todo = pistas.join(" | ");
  assert.ok(todo.includes("PROVEEDOR"), "una etiqueta segura se lista tal cual");
  assert.ok(todo.includes("«enmascarado»"), "1500 parece dato → enmascarado");
  assert.ok(!todo.includes("1500"), "el valor con pinta de monto no viaja");
  assert.ok(/--inspeccionar/.test(todo), "(e) siempre enlaza al paso profundo");
});

// ─── SPEC-ux-arreglos§B2 — frontera de privacidad de las pistas (test de fuga, adversarial) ───
// La regla es POR CONSTRUCCIÓN: las pistas son formas/conteos y etiquetas que pasan
// encabezadoEsSeguro. Jamás el contenido de una celda de datos, un monto, una fecha.
// Estos tests existen ANTES que las pistas: son la vara contra la que se construye §B1.

test("§B2-1: montos y fechas de la fila 1 salen «enmascarado» — nunca su valor crudo", () => {
  // fila 1 SIN las claves (el guard falla → se generan pistas), con un monto y una fecha.
  const csv =
    'etiqueta,"$1,234.00",2026-08-01\n' +
    "fila,500,nota\n";
  const p = prepararCarga(parseCsv(csv), { fechaEvento: EVENTO, hoy: HOY });
  assert.equal(p.ok, false);
  assert.ok(Array.isArray(p.pistas) && p.pistas.length > 0, "debía haber pistas");
  const todo = p.pistas.join(" | ");
  assert.ok(todo.includes("«enmascarado»"), "el monto/fecha de la fila 1 se enmascara");
  assert.ok(!todo.includes("1,234"), "el monto NO viaja ni truncado");
  assert.ok(!todo.includes("2026-08-01"), "la fecha NO viaja");
});

test("§B2-2: un nombre de proveedor distintivo de una fila de datos NO aparece en ninguna pista", () => {
  const csv =
    "col1,col2,col3\n" +
    "PROVEEDOR-CANARIO-XYZ,RESTANTE,obs\n"; // ambas claves en fila 2 → (c) dispara, pero solo el número
  const p = prepararCarga(parseCsv(csv), { fechaEvento: EVENTO, hoy: HOY });
  assert.equal(p.ok, false);
  const todo = p.pistas.join(" | ");
  assert.ok(!todo.includes("PROVEEDOR-CANARIO-XYZ"), "la pista (c) solo dice el número de fila, no el contenido");
  assert.ok(todo.includes("fila 2"), "(c) señala la fila 2 por número");
});
