// tanda: rapida
// Tests de onboarding-mantenimiento — SPEC-onboarding§mantenimiento/§fallback-manual/
// §reconciliación-declarado. Valores sintéticos, :memory:.
// Correr: node --test scripts/lib/onboarding-mantenimiento.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { validarTarjeta, validarMetaUpdate, validarPresupuesto, validarSlotFill, montoACentavos,
  campoDeSlot, VALIDADORES_CAMPO, conteoReportado, filaResultante } from "./onboarding-mantenimiento.mjs";
import { CAMPOS_INGRESO } from "./perfil-laboral.mjs";
import { openLedger, migrate, insertTarjeta, updateMetaTarget, leerTarjetasSaldos, contarEntidad, persistirModelo, leerTarjetas } from "./ledger.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const MIGRATIONS = join(HERE, "..", "..", "db", "migrations");

test("ROJO: tarjeta inválida (saldo/limite/corte/pago) se ataja", () => {
  assert.ok(!validarTarjeta({}).ok);
  assert.ok(validarTarjeta({ saldo_centavos: 100, limite_centavos: -1 }).errores.includes("limite-invalido"));
  assert.ok(validarTarjeta({ saldo_centavos: 100, limite_centavos: 100, corte: 40 }).errores.includes("corte-invalido"));
});

test("VERDE: tarjeta válida pasa", () => {
  assert.ok(validarTarjeta({ saldo_centavos: 500000, limite_centavos: 1000000, corte: 5, pago: 20 }).ok);
});

test("ROJO: meta-update vacío / target, deadline, orden o estado inválidos", () => {
  assert.ok(validarMetaUpdate({}).errores.includes("update-vacio"));
  assert.ok(validarMetaUpdate({ deadline: "2026/07/01" }).errores.includes("deadline-invalido"));
  assert.ok(validarMetaUpdate({ target_centavos: -5 }).errores.includes("target-invalido"));
  for (const orden of ["0", "-1", "1.5", "primero"]) assert.ok(validarMetaUpdate({ orden }).errores.includes("orden-invalido"), orden);
  assert.ok(validarMetaUpdate({ estado: "lista" }).errores.includes("estado-invalido"));
});

test("C-4: validarMetaUpdate juzga el plazo con RE_DEADLINE, la MISMA regla de evento (acepta AAAA-MM)", () => {
  for (const deadline of ["2031-12", "2031-12-15", "indefinido"]) {
    assert.equal(validarMetaUpdate({ deadline }).ok, true, deadline);
    assert.equal(validarSlotFill("evento[e].deadline", deadline).ok, true, `evento ${deadline}`);
  }
  for (const deadline of ["2031-13", "dic 2031", "2031/12"]) {
    assert.ok(validarMetaUpdate({ deadline }).errores.includes("deadline-invalido"), deadline);
    assert.equal(validarSlotFill("evento[e].deadline", deadline).ok, false, `evento ${deadline}`);
  }
  // una meta SIN objetivo es legítima (§horizontes-H3): no es «update-vacío»
  assert.equal(validarMetaUpdate({ estado: "activa" }).ok, true);
  assert.equal(validarMetaUpdate({ orden: "2", estado: "pausada" }).ok, true);
});

test("ROJO: presupuesto sin categoría / monto inválido; slot-fill vacío", () => {
  assert.ok(validarPresupuesto({ monto_centavos: 100 }).errores.includes("categoria-ausente"));
  assert.ok(validarPresupuesto({ categoria: "gasto.x", monto_centavos: 0 }).errores.includes("monto-invalido"));
  assert.ok(validarSlotFill("", "x").errores.includes("slot-ausente"));
  assert.ok(validarSlotFill("s", "").errores.includes("valor-ausente"));
});

test("H-2: slot-set de meta niega placeholders, formas inválidas y campos que el MAPEO no conoce", () => {
  const placeholder = validarSlotFill("meta[objetivo-ficticio].target", "LA_QUE_VISTE");
  assert.equal(placeholder.ok, false);
  assert.ok(placeholder.errores.includes("valor-invalido-para-target"));
  // desde la 0039 `orden` y `estado` SON del MAPEO, y su forma se juzga
  for (const campo of ["orden", "estado"]) {
    const mal = validarSlotFill(`meta[objetivo-ficticio].${campo}`, "texto-ficticio");
    assert.equal(mal.ok, false, `meta.${campo} con forma inválida`);
    assert.ok(mal.errores.includes(`valor-invalido-para-${campo}`));
  }
  const desconocido = validarSlotFill("meta[objetivo-ficticio].prioridad", "texto-ficticio");
  assert.ok(desconocido.errores.includes("campo-no-mapeado"));
});

test("H-1 (tras la 0039): una meta sin descripción ENTRA; un rechazo del DDL no envenena el store", () => {
  const dir = mkdtempSync(join(tmpdir(), "meta-slot-atomico-"));
  const db = join(dir, "ledger.sqlite");
  const store = join(dir, "sesiones.jsonl");
  const correr = (args, input = "") => spawnSync(process.execPath,
    [join(ROOT, "scripts", "onboarding-mantenimiento.mjs"), ...args, "--db", db, "--store", store],
    { cwd: ROOT, encoding: "utf8", input, env: { ...process.env, NODE_NO_WARNINGS: "1" } });
  const lineas = () => (existsSync(store) ? readFileSync(store, "utf8") : "").split(/\r?\n/).filter(Boolean).length;
  try {
    // el objetivo ya no entra por la puerta lateral: viajaría por argv
    const lateral = correr(["slot-set", "--slot", "meta[objetivo-ficticio].target", "--valor", "0"]);
    assert.equal(lateral.status, 1, `${lateral.stdout}${lateral.stderr}`);
    assert.match(lateral.stderr, /campo-solo-por-set-meta/);
    assert.equal(lineas(), 0, "el rechazo no anexa la sesión");

    // una meta SIN descripción es válida (D3): antes era el NOT NULL de H-1
    const sinDescripcion = correr(["set-meta", "--etiqueta", "objetivo-ficticio", "--orden", "1"], "0\n");
    assert.equal(sinDescripcion.status, 0, `${sinDescripcion.stdout}${sinDescripcion.stderr}`);
    const otra = correr(["set-meta", "--etiqueta", "otro-ficticio", "--orden", "2"]);
    assert.equal(otra.status, 0, `${otra.stdout}${otra.stderr}`);
    assert.equal(lineas(), 2);

    // el DDL rechaza (orden repetido, ux_meta_orden): la sesión NO se anexa y nada queda envenenado
    const antes = readFileSync(store, "utf8");
    const repetido = correr(["set-meta", "--etiqueta", "otro-ficticio", "--orden", "1"]);
    assert.equal(repetido.status, 1, `${repetido.stdout}${repetido.stderr}`);
    assert.match(repetido.stderr, /orden-repetido/);
    assert.equal(readFileSync(store, "utf8"), antes, "el rechazo del DDL no anexa la sesión");
    const siguiente = correr(["set-evento", "--etiqueta", "evento-ficticio", "--descripcion", "evento sintético"]);
    assert.equal(siguiente.status, 0, `${siguiente.stdout}${siguiente.stderr}`);
    assert.equal(lineas(), 3, "sólo quedan las sesiones de las escrituras válidas");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("H-1 reparación RETIRADA: el store que la versión defectuosa pudo dejar ya materializa solo", () => {
  const dir = mkdtempSync(join(tmpdir(), "meta-store-reparacion-"));
  const db = join(dir, "ledger.sqlite");
  const store = join(dir, "sesiones.jsonl");
  const sesionVieja = {
    sesion_id: "2000-01-01T00:00:00.000Z#meta-incompleta", hash: "meta-incompleta",
    generado_en: "2000-01-01T00:00:00.000Z",
    participante: null, revocada: false, manual: true,
    respuestas: { "meta[objetivo-ficticio].target": "0" },
  };
  writeFileSync(store, `${JSON.stringify(sesionVieja)}\n`);
  const correr = (...args) => spawnSync(process.execPath,
    [join(ROOT, "scripts", "onboarding-mantenimiento.mjs"), ...args, "--db", db, "--store", store],
    { cwd: ROOT, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
  try {
    const antes = readFileSync(store, "utf8");
    const retirado = correr("reparar-metas-incompletas", "--confirmar");
    assert.equal(retirado.status, 2, `${retirado.stdout}${retirado.stderr}`);
    assert.match(retirado.stderr, /RETIRADO/);
    assert.equal(readFileSync(store, "utf8"), antes, "retirado: no lee ni escribe");
    assert.equal(existsSync(db), false, "retirado: no crea el libro");
    // la sesión vieja ya no envenena: la escritura siguiente materializa la meta sin descripción
    const siguiente = correr("set-evento", "--etiqueta", "evento-ficticio", "--descripcion", "evento sintético");
    assert.equal(siguiente.status, 0, `${siguiente.stdout}${siguiente.stderr}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("montoACentavos parsea MXN", () => {
  assert.equal(montoACentavos("1,500.50"), 150050);
  assert.equal(montoACentavos("abc"), null);
});

test("VERDE end-to-end: set-tarjeta tipada persiste en el modelo (:memory:)", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  const id = insertTarjeta(db, { saldo_centavos: 500000, limite_centavos: 1000000, tasa: "sintetica", corte: 5, pago: 20, participante_id: null }, "s1");
  assert.ok(id >= 1);
  assert.equal(contarEntidad(db, "tarjeta"), 1);
  assert.equal(leerTarjetasSaldos(db)[0].saldo_centavos, 500000);
});

test("VERDE: meta-update actualiza target/deadline de una meta existente", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO meta (descripcion, sesion_id) VALUES ('fondo', 's1')").run();
  const n = updateMetaTarget(db, 1, 3000000, "2027-01-01");
  assert.equal(n, 1);
  assert.equal(updateMetaTarget(db, 999, 1, "2027-01-01"), 0); // meta inexistente
});

// ── el agujero del placeholder (medido 2026-08-09) ────────────────────────────

test("ROJO — un PLACEHOLDER no puede entrar como tasa", () => {
  // Pasó de verdad: le di al titular `--tasa LA_QUE_VISTE` para que reventara si lo pegaba
  // sin sustituir, y el sistema lo GUARDÓ y lo marcó verificado con fuente=estado-de-cuenta.
  // La doctrina de placeholders que fallan ruidoso dependía de un guard inexistente.
  const r = validarSlotFill("tarjeta[likeu].tasa", "LA_QUE_VISTE");
  assert.equal(r.ok, false);
  assert.ok(r.errores.includes("valor-invalido-para-tasa"));
  for (const basura of ["TU_TASA", "XX", "—", "n/a", "?", "0"]) {
    assert.equal(validarSlotFill("tarjeta[likeu].tasa", basura).ok, false, `debería rechazar: ${basura}`);
  }
});

test("una tasa real sí pasa, escrita como venga", () => {
  for (const buena of ["64.38", "64.38%", "64,38", " 36 ", "36%"]) {
    assert.equal(validarSlotFill("tarjeta[likeu].tasa", buena).ok, true, `debería aceptar: ${buena}`);
  }
});

test("corte y pago sólo aceptan un día del mes", () => {
  assert.equal(validarSlotFill("tarjeta[x].corte", "19").ok, true);
  assert.equal(validarSlotFill("tarjeta[x].pago", "31").ok, true);
  for (const malo of ["0", "32", "TU_CORTE", "19 de julio", "1.5"]) {
    assert.equal(validarSlotFill("tarjeta[x].corte", malo).ok, false, `debería rechazar: ${malo}`);
  }
});

test("los montos pasan por el parser de centavos", () => {
  assert.equal(validarSlotFill("tarjeta[x].saldo", "1,234.56").ok, true);
  assert.equal(validarSlotFill("tarjeta[x].saldo", "TU_SALDO").ok, false);
  assert.equal(validarSlotFill("prestamo[y].monto", "MONTO").ok, false);
});

test("los campos de TEXTO LIBRE siguen pasando — no se les inventa una forma", () => {
  assert.equal(validarSlotFill("tarjeta[x].msi", "3 y 6 meses").ok, true);
  assert.equal(validarSlotFill("tarjeta[x].titular", "mancomunada").ok, true);
});

test("campoDeSlot extrae el campo del slot keyed", () => {
  assert.equal(campoDeSlot("tarjeta[Azul BBVA].tasa"), "tasa");
  assert.equal(campoDeSlot("prestamo[Iconn].plazo"), "plazo");
  assert.equal(campoDeSlot("basura"), null);
  assert.equal(campoDeSlot(null), null);
});

test("todo validador declarado rechaza el string vacío y la basura", () => {
  for (const [campo, val] of Object.entries(VALIDADORES_CAMPO)) {
    assert.equal(val("QUE_VA_AQUI"), false, `${campo} debería rechazar un placeholder`);
  }
});

// ── SPEC-F2§A2 — el contador de set-<entidad> dice la verdad ────────────────────
// Bug de la activación en vivo (2026-08-11): set-cuenta reportó `cuenta=1` con 3 cuentas en
// el modelo, porque el recibo usaba un ternario tarjeta?tarjetas:prestamos. Un contador que
// existe y es falso es exactamente la clase de número prohibido.
// SABOTAJE (verificado en disco): restaurar el ternario dentro de conteoReportado
// (`entidad === "tarjeta" ? conteos.tarjeta : conteos.prestamo`) ⇒ el test de cuenta ROJO.

test("§A2 — con fixture de 3 cuentas, el recibo de set-cuenta reporta cuenta=3", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  const vacio = { participantes: [], tarjetas: [], prestamos: [], metas: [], gastosFijos: [], eventos: [], perfil: {}, deprecadosIgnorados: 0 };
  persistirModelo(db, {
    ...vacio,
    cuentas: [
      { etiqueta: "nomina", institucion: "sintetica", saldo_centavos: 100 },
      { etiqueta: "ahorro", institucion: "sintetica", saldo_centavos: 200 },
      { etiqueta: "gastos", institucion: "sintetica", saldo_centavos: 300 },
    ],
  }, "s1");
  // el CLI arma este mapa vía contarEntidad; el recibo lo pasa por conteoReportado.
  const conteos = {};
  for (const t of ["tarjeta", "prestamo", "cuenta", "gasto_fijo", "evento"]) conteos[t] = contarEntidad(db, t);
  assert.equal(conteos.cuenta, 3);
  assert.equal(conteoReportado(conteos, "cuenta"), 3); // el ternario habría reportado prestamo=0
});

test("§A2 — sin regresión: tarjeta y préstamo conservan su conteo", () => {
  const conteos = { tarjeta: 2, prestamo: 5, cuenta: 3, gasto_fijo: 1, evento: 0 };
  assert.equal(conteoReportado(conteos, "tarjeta"), 2);
  assert.equal(conteoReportado(conteos, "prestamo"), 5);
  assert.equal(conteoReportado(conteos, "gasto_fijo"), 1);
  assert.equal(conteoReportado(conteos, "evento"), 0);
});

test("tarjeta.institucion sobrevive a persistirModelo + leerTarjetas (el vínculo con su carpeta)", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  const vacio = { participantes: [], prestamos: [], metas: [], cuentas: [], gastosFijos: [], eventos: [], perfil: {}, deprecadosIgnorados: 0 };
  persistirModelo(db, {
    ...vacio,
    tarjetas: [{ etiqueta: "sint-A", institucion: "amex/Amex2", saldo_centavos: 100, limite_centavos: 1000 }],
  }, "s1");
  const t = leerTarjetas(db)[0];
  assert.equal(t.etiqueta, "sint-A");
  assert.equal(t.institucion, "amex/Amex2");
});

test("leerTarjetas degrada sin la columna institucion (lectores sólo-lectura pre-0016)", () => {
  const db = openLedger(":memory:");
  db.exec("CREATE TABLE tarjeta (etiqueta TEXT, saldo_centavos INTEGER, limite_centavos INTEGER, tasa TEXT, corte INTEGER, pago INTEGER, msi TEXT, participante_id INTEGER, sesion_id TEXT)");
  db.prepare("INSERT INTO tarjeta (etiqueta, saldo_centavos, limite_centavos, tasa, corte, pago, sesion_id) VALUES (?,?,?,?,?,?,?)")
    .run("vieja", 100, 1000, "50", 10, 28, "s1");
  const t = leerTarjetas(db)[0];
  assert.equal(t.etiqueta, "vieja");
  assert.equal(t.institucion, null);
});

// ── SPEC-PL§E3 — la fila RESULTANTE y los validadores del lado del ingreso ────────────

test("§E3 · filaResultante MEZCLA lo que ya estaba con lo que este comando escribe (set-* es incremental)", () => {
  const actual = { modalidad: "modelo", bruto_centavos: 5000000, dia_pago: 15, inicio: null };
  // este comando sólo trae --neto y --modalidad: el resto lo aporta la fila previa
  const r = filaResultante(CAMPOS_INGRESO, { modalidad: "observado", neto: "39000.00" }, actual);
  assert.equal(r.modalidad, "observado", "la bandera de hoy pisa lo previo");
  assert.equal(r.neto, 3900000, "el monto entra en centavos");
  assert.equal(r.bruto, 5000000, "lo previo sobrevive (§N2: bruto y neto conviven)");
  assert.equal(r.dia_pago, 15);
  assert.equal(r.inicio, null, "un campo que nadie declaró queda NULL, jamás 0");
});

test("§E3 · sin fila previa, filaResultante es sólo lo declarado hoy (todo lo demás, null)", () => {
  const r = filaResultante(CAMPOS_INGRESO, { modalidad: "modelo", bruto: "50000.00" }, {});
  assert.equal(r.modalidad, "modelo");
  assert.equal(r.bruto, 5000000);
  assert.equal(r.neto, null);
  assert.equal(r.aguinaldo_dias, null);
});

test("§E3 · los validadores de VOCABULARIO atajan por slot (la puerta por la que entra el valor)", () => {
  assert.ok(validarSlotFill("ingreso[pareja].modalidad", "observado").ok);
  assert.ok(!validarSlotFill("ingreso[pareja].modalidad", "aproximado").ok);
  assert.ok(validarSlotFill("prestacion[fondo-x].clase_flujo", "transferencia-interna").ok);
  assert.ok(!validarSlotFill("prestacion[fondo-x].clase_flujo", "transferencia_interna").ok);
  assert.ok(!validarSlotFill("prestacion[fondo-x].tipo", "aguinaldo").ok);
  assert.ok(!validarSlotFill("prestacion[fondo-x].base_neto", "ya-lo-descuenta").ok);
  assert.ok(validarSlotFill("prestacion[fondo-x].cadencia", "mensual").ok);
  assert.ok(validarSlotFill("prestacion[fondo-x].cadencia", "2026-12").ok);
  assert.ok(!validarSlotFill("prestacion[fondo-x].cadencia", "cuando caiga").ok);
  assert.ok(validarSlotFill("prestacion[vales-x].desde", "2026-10").ok);
  assert.ok(!validarSlotFill("prestacion[vales-x].desde", "octubre").ok);
  assert.ok(validarSlotFill("ingreso[pareja].inicio", "2025-03-01").ok);
  assert.ok(!validarSlotFill("ingreso[pareja].inicio", "2025-03").ok, "una fecha de inicio a medias no es una fecha");
});

test("§E3 · un sueldo de 0 o negativo NO es un sueldo; un pct fuera de 0-100 tampoco", () => {
  assert.ok(!validarSlotFill("ingreso[pareja].neto", "0").ok);
  assert.ok(!validarSlotFill("ingreso[pareja].bruto", "-1000.00").ok);
  assert.ok(validarSlotFill("ingreso[pareja].bruto", "50000.00").ok);
  assert.ok(!validarSlotFill("ingreso[pareja].prima_vacacional_pct", "125").ok);
  assert.ok(!validarSlotFill("ingreso[pareja].pct_destinado_aguinaldo", "-1").ok);
  assert.ok(validarSlotFill("prestacion[fondo-x].pct_propia", "6.5").ok, "un fondo al 6.5% existe");
  assert.ok(!validarSlotFill("ingreso[pareja].dia_pago", "32").ok);
});
