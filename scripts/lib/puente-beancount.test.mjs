// Tests del PUENTE a beancount — la superficie de solo lectura (SPEC-finanzas§reporting).
// Fixtures SINTÉTICOS: etiquetas de cuenta, fechas y cifras inventadas. Ni un monto real, ni un
// número de cuenta, ni una descripción de un documento del capitán.
//
// Lo que se fija, en orden de importancia:
//   1. LAS DOS GUARDAS, y se VEN actuar: sin convención de signo la institución se OMITE y se
//      CUENTA (jamás se adivina el tipo de cuenta), y sin saldo anterior NO se inventa apertura
//      — que acá significa que tampoco salen sus movimientos, porque emitirlos sin apertura es
//      AFIRMAR que la apertura vale cero.
//   2. El signo: la posting es `monto_centavos` tal cual en las DOS convenciones, y lo que se
//      invierte es el SALDO (beancount lleva el pasivo negativo; este repo, positivo).
//   3. Que el puente NO aflojó el juez: `tolerance_multiplier "0"` siempre en la cabecera.
//   4. Que el censo es LEAK-SAFE: conteos y motivos, ni una cifra.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MOTIVOS_OMISION,
  MOTIVOS_SALIDA,
  MOTIVOS_SIN_ASERCION,
  importeDeCentavos,
  libroBeancount,
  nombreDeCuenta,
  permisoDeSalida,
} from "./puente-beancount.mjs";

// ── Ayudas de fixture (todo inventado) ───────────────────────────────────────────────────────
const mov = (institucion, periodo, fecha, monto, extra = {}) => ({
  institucion, periodo, fecha, descripcion: "MOVIMIENTO SINTETICO",
  monto_centavos: monto, moneda: "MXN", origen_sha256: "sha-sintetico", ...extra,
});
const ase = (institucion, periodo, convencion, anterior, cierre, extra = {}) => ({
  institucion, periodo, convencion,
  saldo_anterior_centavos: anterior, saldo_cierre_centavos: cierre,
  saldo_a_meses_centavos: null, ...extra,
});
const motivos = (lista) => lista.map((o) => o.motivo);

// ── 1. El camino feliz, en las DOS convenciones ──────────────────────────────────────────────

test("activo: apertura declarada + movimientos + aserción, todo con el signo directo", () => {
  const { texto, censo } = libroBeancount({
    movimientos: [mov("banco/corriente", "2026-01", "2026-01-05", 50000), mov("banco/corriente", "2026-01", "2026-01-20", -12500)],
    aserciones: [ase("banco/corriente", "2026-01", "activo", 100000, 137500)],
  });
  assert.equal(censo.cuentas.length, 1);
  assert.equal(censo.cuentas[0].cuenta, "Assets:Banco:Corriente");
  assert.equal(censo.cuentas[0].asercion, true);
  assert.equal(censo.movimientos, 2);
  assert.match(texto, /2026-01-04 open Assets:Banco:Corriente MXN/);
  assert.match(texto, /Assets:Banco:Corriente {2}1000\.00 MXN/);          // apertura, signo directo
  assert.match(texto, /Assets:Banco:Corriente {2}500\.00 MXN/);           // abono tal cual
  assert.match(texto, /Assets:Banco:Corriente {2}-125\.00 MXN/);          // cargo tal cual
  assert.match(texto, /2026-01-21 balance Assets:Banco:Corriente {2}1375\.00 MXN/);
});

test("deuda: la POSTING no cambia de signo; el SALDO sí (beancount lleva el pasivo negativo)", () => {
  // La ecuación del repo es `cierre = anterior − Σmonto` (deltaSaldo). Acá: 45000 − (−30000+20000) = 55000.
  const { texto } = libroBeancount({
    movimientos: [mov("emisor/tarjeta", "2026-01", "2026-01-08", -30000), mov("emisor/tarjeta", "2026-01", "2026-01-25", 20000)],
    aserciones: [ase("emisor/tarjeta", "2026-01", "deuda", 45000, 55000)],
  });
  assert.match(texto, /Liabilities:Emisor:Tarjeta {2}-450\.00 MXN/);      // apertura NEGADA
  assert.match(texto, /Liabilities:Emisor:Tarjeta {2}-300\.00 MXN/);      // el cargo, tal cual
  assert.match(texto, /Liabilities:Emisor:Tarjeta {2}200\.00 MXN/);       // el pago, tal cual
  assert.match(texto, /balance Liabilities:Emisor:Tarjeta {2}-550\.00 MXN/);
  // Y la aserción CUADRA por construcción: −450 + (−300) + 200 = −550.
});

test("la cabecera aprieta la tolerancia a CERO — sin eso, un centavo entero pasa con exit 0", () => {
  const { texto } = libroBeancount({});
  assert.match(texto, /option "tolerance_multiplier" "0"/);
  assert.match(texto, /option "operating_currency" "MXN"/);
});

// ── 2. GUARDA 1 — sin convención de signo se OMITE y se CUENTA ───────────────────────────────

test("GUARDA 1: institución sin ninguna aserción ⇒ omitida, contada, y sus filas NO salen", () => {
  const { texto, censo } = libroBeancount({
    movimientos: [mov("banco-mudo", "2026-01", "2026-01-10", -1000, { descripcion: "NO DEBE APARECER" })],
    aserciones: [],
  });
  assert.deepEqual(censo.omitidas, [{ institucion: "banco-mudo", motivo: "sin-convencion" }]);
  assert.equal(censo.cuentas.length, 0);
  assert.equal(censo.movimientos, 0);
  assert.doesNotMatch(texto, /NO DEBE APARECER/);
  assert.doesNotMatch(texto, /banco-mudo|Banco-mudo/i);
});

test("GUARDA 1: una convención que no está en el vocabulario NO cae a un default", () => {
  const { censo } = libroBeancount({
    movimientos: [mov("banco/x", "2026-01", "2026-01-10", -1000)],
    aserciones: [ase("banco/x", "2026-01", "mixta", 1000, 2000)],
  });
  assert.deepEqual(motivos(censo.omitidas), ["convencion-desconocida"]);
});

test("GUARDA 1: dos periodos que declaran convenciones distintas NO eligen una", () => {
  const { censo } = libroBeancount({
    movimientos: [mov("banco/y", "2026-01", "2026-01-10", -1000)],
    aserciones: [ase("banco/y", "2026-01", "activo", 1000, 0), ase("banco/y", "2026-02", "deuda", 0, 1000)],
  });
  assert.deepEqual(motivos(censo.omitidas), ["convencion-en-conflicto"]);
});

// ── 3. GUARDA 2 — sin saldo anterior NO se inventa una apertura ──────────────────────────────

test("GUARDA 2: saldo anterior NULL ⇒ ni apertura ni cuenta; se cuenta con su motivo", () => {
  const { texto, censo } = libroBeancount({
    movimientos: [mov("banco/sin-apertura", "2026-01", "2026-01-11", -2000, { descripcion: "TAMPOCO APARECE" })],
    aserciones: [ase("banco/sin-apertura", "2026-01", "activo", null, 98000)],
  });
  assert.deepEqual(censo.omitidas, [{ institucion: "banco/sin-apertura", motivo: "sin-saldo-anterior" }]);
  assert.equal(censo.cuentas.length, 0);
  assert.doesNotMatch(texto, /TAMPOCO APARECE/);
  assert.doesNotMatch(texto, /Apertura declarada/);
  // Lo que este test existe para impedir: una apertura en CERO puesta por la herramienta.
  assert.doesNotMatch(texto, /0\.00 MXN/);
});

test("GUARDA 2: la aserción de saldo del periodo tampoco se emite sin apertura", () => {
  const { texto } = libroBeancount({
    movimientos: [mov("banco/sin-apertura", "2026-01", "2026-01-11", -2000)],
    aserciones: [ase("banco/sin-apertura", "2026-01", "activo", null, 98000)],
  });
  assert.doesNotMatch(texto, /balance /);
});

// ── 4. Las otras omisiones, cada una nombrada ────────────────────────────────────────────────

test("una aserción huérfana (sin ni una fila) no escribe un libro vacío: se cuenta", () => {
  const { censo } = libroBeancount({ movimientos: [], aserciones: [ase("banco/z", "2026-01", "activo", 100, 100)] });
  assert.deepEqual(motivos(censo.omitidas), ["sin-movimientos"]);
});

test("una etiqueta que no produce nombre legal de beancount se OMITE, no se sustituye", () => {
  const { censo } = libroBeancount({
    movimientos: [mov("2026", "2026-01", "2026-01-10", -1)],
    aserciones: [ase("2026", "2026-01", "activo", 0, -1)],
  });
  assert.deepEqual(motivos(censo.omitidas), ["nombre-de-cuenta-no-formable"]);
});

test("periodos NO consecutivos: la cuenta sale, la aserción acumulada NO", () => {
  const { texto, censo } = libroBeancount({
    movimientos: [mov("banco/h", "2026-01", "2026-01-10", -1000), mov("banco/h", "2026-03", "2026-03-10", -1000)],
    aserciones: [ase("banco/h", "2026-01", "activo", 5000, 4000), ase("banco/h", "2026-03", "activo", 4000, 3000)],
  });
  assert.equal(censo.cuentas.length, 1);
  assert.equal(censo.cuentas[0].asercion, false);
  assert.deepEqual(motivos(censo.sinAsercion), ["periodos-con-hueco"]);
  assert.doesNotMatch(texto, /balance /);
});

test("un periodo con movimientos que ninguna aserción cubre tampoco deja asertar el acumulado", () => {
  const { censo } = libroBeancount({
    movimientos: [mov("banco/i", "2026-01", "2026-01-10", -1000), mov("banco/i", "2026-02", "2026-02-10", -1000)],
    aserciones: [ase("banco/i", "2026-01", "activo", 5000, 4000)],
  });
  assert.deepEqual(motivos(censo.sinAsercion), ["estado-sin-asercion"]);
});

test("un cierre con deuda a meses (0017) NO se asierta: el diferimiento MSI no cruza la frontera", () => {
  const { texto, censo } = libroBeancount({
    movimientos: [mov("emisor/msi", "2026-01", "2026-01-10", -1000)],
    aserciones: [ase("emisor/msi", "2026-01", "deuda", 5000, 7000, { saldo_a_meses_centavos: 1000 })],
  });
  assert.deepEqual(motivos(censo.sinAsercion), ["saldo-a-meses-sin-modelo"]);
  assert.doesNotMatch(texto, /balance /);
  assert.equal(censo.cuentas[0].movimientos, 1);        // los movimientos SÍ salen
});

test("una cuenta que mezcla monedas no recibe una aserción sobre un total que no existe", () => {
  const { censo } = libroBeancount({
    movimientos: [mov("banco/j", "2026-01", "2026-01-10", -1000), mov("banco/j", "2026-01", "2026-01-11", -1000, { moneda: "USD" })],
    aserciones: [ase("banco/j", "2026-01", "activo", 5000, 3000)],
  });
  assert.deepEqual(motivos(censo.sinAsercion), ["moneda-mixta"]);
});

// ── 5. El cajón de §D1, la procedencia, y el leak-safe del censo ─────────────────────────────

test("el cajón de §D1 NO entra al libro y se CUENTA — su ausencia no es silenciosa", () => {
  const { texto, censo } = libroBeancount({
    movimientos: [mov("banco/k", "2026-01", "2026-01-10", -1000)],
    aserciones: [ase("banco/k", "2026-01", "activo", 5000, 4000)],
    fueraDeDetalle: 3,
  });
  assert.equal(censo.fueraDeDetalle, 3);
  assert.equal(censo.movimientos, 1);
  assert.equal((texto.match(/^2026-\d\d-\d\d \* /gm) || []).length, 2);   // apertura + 1 movimiento
});

test("la procedencia VIAJA como metadato, y sólo la que el ledger tiene", () => {
  const { texto } = libroBeancount({
    movimientos: [
      mov("banco/l", "2026-01", "2026-01-10", -1000, { reconstruida_importe_por: "cadena-de-saldo" }),
      mov("banco/l", "2026-01", "2026-01-11", -1000),
    ],
    aserciones: [ase("banco/l", "2026-01", "activo", 5000, 3000)],
  });
  assert.match(texto, /reconstruida-importe-por: "cadena-de-saldo"/);
  assert.equal((texto.match(/origen-sha256:/g) || []).length, 2);
  assert.equal((texto.match(/reconstruida-importe-por:/g) || []).length, 1);
});

test("SPEC-F2§H1 (C3) — la fila ADOPTADA de la tabla A también lleva su procedencia, y sólo ella", () => {
  const { texto } = libroBeancount({
    movimientos: [
      mov("banco/l2", "2026-01", "2026-01-10", -1000, { adoptada_de: "tabla-a-meses" }),
      mov("banco/l2", "2026-01", "2026-01-11", -1000),
    ],
    aserciones: [ase("banco/l2", "2026-01", "deuda", 5000, 7000)],
  });
  assert.match(texto, /adoptada-de: "tabla-a-meses"/);
  assert.equal((texto.match(/adoptada-de:/g) || []).length, 1, "la fila leída del desglose no lleva la marca");
});

test("el CENSO es leak-safe: conteos y motivos, ni una cifra del libro", () => {
  const { censo } = libroBeancount({
    movimientos: [mov("banco/m", "2026-01", "2026-01-10", -123456, { descripcion: "DESCRIPCION SECRETA" })],
    aserciones: [ase("banco/m", "2026-01", "activo", 987654, 864198)],
  });
  const serializado = JSON.stringify(censo);
  for (const cifra of ["123456", "1234.56", "987654", "9876.54", "864198", "8641.98", "DESCRIPCION SECRETA"]) {
    assert.doesNotMatch(serializado, new RegExp(cifra), `el censo filtró ${cifra}`);
  }
});

// ── 6. Las piezas puras ──────────────────────────────────────────────────────────────────────

test("importeDeCentavos no sale de la aritmética entera", () => {
  assert.equal(importeDeCentavos(0), "0.00");
  assert.equal(importeDeCentavos(5), "0.05");
  assert.equal(importeDeCentavos(-5), "-0.05");
  assert.equal(importeDeCentavos(-123456789), "-1234567.89");
  // El caso que un float redondearía mal: 0.1 + 0.2 nunca participa.
  assert.equal(importeDeCentavos(30), "0.30");
});

test("nombreDeCuenta es determinista y fail-closed", () => {
  assert.equal(nombreDeCuenta("santander/corriente", "activo"), "Assets:Santander:Corriente");
  assert.equal(nombreDeCuenta("crédito/likeu", "deuda"), "Liabilities:Credito:Likeu");
  assert.equal(nombreDeCuenta("amex/Amex2", "deuda"), "Liabilities:Amex:Amex2");
  assert.equal(nombreDeCuenta("banco", "mixta"), null);      // sin convención, sin nombre
  assert.equal(nombreDeCuenta("2026", "activo"), null);      // no empieza por letra
  assert.equal(nombreDeCuenta("banco//x", "activo"), null);  // segmento vacío
});

test("una descripción con comillas no rompe la sintaxis del libro", () => {
  const { texto } = libroBeancount({
    movimientos: [mov("banco/n", "2026-01", "2026-01-10", -1, { descripcion: 'PAGO "ABC" \\ REF' })],
    aserciones: [ase("banco/n", "2026-01", "activo", 100, 99)],
  });
  assert.match(texto, /"PAGO \\"ABC\\" \\\\ REF"/);
});

test("permisoDeSalida es fail-closed en los TRES ciegos", () => {
  const raiz = "/repo";
  assert.equal(permisoDeSalida({ rutaResuelta: "/repo/output/l.beancount", raizGit: raiz, ignoradaPorGit: true }).ok, true);
  assert.equal(permisoDeSalida({ rutaResuelta: "/repo/scripts/l.beancount", raizGit: raiz, ignoradaPorGit: false }).motivo, "salida-rastreable");
  assert.equal(permisoDeSalida({ rutaResuelta: "/repo/output/l.beancount", raizGit: raiz, ignoradaPorGit: null }).motivo, "ignorado-no-medible");
  assert.equal(permisoDeSalida({ rutaResuelta: "/fuera/l.beancount", raizGit: raiz, ignoradaPorGit: null }).ok, true);
  assert.equal(permisoDeSalida({ rutaResuelta: "/repo/output/l.beancount", raizGit: null, ignoradaPorGit: true }).motivo, "sin-raiz-git");
  assert.equal(permisoDeSalida({ rutaResuelta: null, raizGit: raiz, ignoradaPorGit: null }).motivo, "salida-no-resoluble");
  // `/repotorio` NO está dentro de `/repo`: el prefijo se compara con la barra puesta.
  assert.equal(permisoDeSalida({ rutaResuelta: "/repotorio/l.beancount", raizGit: raiz, ignoradaPorGit: false }).ok, true);
});

test("una HOJA que es symlink se niega por su nombre, aunque su destino fuera aceptable", () => {
  // El agujero MEDIDO: `output/libro.beancount` → `../docs/algo.beancount` hacía que
  // `check-ignore` contestara «ignorada» (evalúa `output/`) mientras la escritura seguía el
  // enlace hasta un directorio TRACKEADO. Seguir el enlace significa juzgar una ruta y escribir
  // en otra, así que se niega aunque el destino esté fuera del árbol.
  const raiz = "/repo";
  assert.equal(
    permisoDeSalida({ rutaResuelta: "/repo/output/l.beancount", raizGit: raiz, ignoradaPorGit: true, hojaEsSymlink: true }).motivo,
    "salida-es-symlink",
  );
  assert.equal(
    permisoDeSalida({ rutaResuelta: "/fuera/l.beancount", raizGit: raiz, ignoradaPorGit: true, hojaEsSymlink: true }).motivo,
    "salida-es-symlink",
  );
  // Y no poder MIRAR la hoja tampoco es vía libre: ciego no es verde.
  assert.equal(
    permisoDeSalida({ rutaResuelta: "/repo/output/l.beancount", raizGit: raiz, ignoradaPorGit: true, hojaEsSymlink: null }).motivo,
    "hoja-no-medible",
  );
  // El default es `false` (la hoja no existe todavía), que es el caso normal de una exportación.
  assert.equal(permisoDeSalida({ rutaResuelta: "/repo/output/l.beancount", raizGit: raiz, ignoradaPorGit: true }).ok, true);
});

test("el guard de la hoja corre ANTES que cualquier otra medición", () => {
  // Si el orden se invirtiera, una hoja-enlace bajo una ruta rastreable reportaría
  // `salida-rastreable` y el defecto real quedaría sin nombre en la terminal.
  const r = permisoDeSalida({ rutaResuelta: "/repo/scripts/l.beancount", raizGit: null, ignoradaPorGit: false, hojaEsSymlink: true });
  assert.equal(r.motivo, "salida-es-symlink");
});

test("MOTIVOS_SALIDA es un vocabulario CERRADO que cubre todas las negativas posibles", () => {
  const raiz = "/repo";
  const casos = [
    { rutaResuelta: "/repo/x", raizGit: raiz, ignoradaPorGit: true, hojaEsSymlink: null },
    { rutaResuelta: "/repo/x", raizGit: raiz, ignoradaPorGit: true, hojaEsSymlink: true },
    { rutaResuelta: "/repo/x", raizGit: null, ignoradaPorGit: true },
    { rutaResuelta: null, raizGit: raiz, ignoradaPorGit: true },
    { rutaResuelta: "/repo/x", raizGit: raiz, ignoradaPorGit: null },
    { rutaResuelta: "/repo/x", raizGit: raiz, ignoradaPorGit: false },
  ];
  const vistos = casos.map((c) => permisoDeSalida(c).motivo);
  assert.deepEqual(vistos.slice().sort(), MOTIVOS_SALIDA.slice().sort());
});

test("los vocabularios de motivos son CERRADOS y todo motivo emitido está en su lista", () => {
  const { censo } = libroBeancount({
    movimientos: [
      mov("banco-mudo", "2026-01", "2026-01-10", -1),
      mov("banco/h", "2026-01", "2026-01-10", -1), mov("banco/h", "2026-03", "2026-03-10", -1),
    ],
    aserciones: [
      ase("banco/z", "2026-01", "activo", 1, 1),
      ase("banco/h", "2026-01", "activo", 5, 4), ase("banco/h", "2026-03", "activo", 4, 3),
    ],
  });
  assert.ok(censo.omitidas.length > 0 && censo.sinAsercion.length > 0);
  for (const o of censo.omitidas) assert.ok(MOTIVOS_OMISION.includes(o.motivo), `motivo fuera del vocabulario: ${o.motivo}`);
  for (const s of censo.sinAsercion) assert.ok(MOTIVOS_SIN_ASERCION.includes(s.motivo), `motivo fuera del vocabulario: ${s.motivo}`);
});
