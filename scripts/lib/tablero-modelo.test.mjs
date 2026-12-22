// tanda: rapida
// Tests del constructor real del tablero — SPEC-tablero§8 (enmienda --db) + §3 (compuerta).
//
// La promesa que se falsea acá NO es "¿se ve lindo?" sino la ORDEN del capitán: un panel
// cuyos campos no están verificados NO rinde cifra — rinde el hueco y su precondición. Se
// construye el modelo DESDE UN LEDGER (real o sintético en memoria) y se renderiza: la
// compuerta se VE negarse, no se razona.
//
// Ledgers SINTÉTICOS en memoria/tmp siempre; ningún test lee data/, config/, output/ ni
// el ledger real.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger, migrate } from "./ledger.mjs";
import { construirModelo, quincenaDe, personaDeParticipante } from "./tablero-modelo.mjs";
import { renderTablero } from "./tablero.mjs";

// El tablero con --db pinta los nombres de la lista del hogar de esta copia: se apunta a un lugar vacío para no leer los de quien corre la prueba.
process.env.FC_HOGAR_DIR = join(tmpdir(), "sin-hogar-" + process.pid);

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const MIGRATIONS = join(RAIZ, "db", "migrations");
const HOY = "2026-08-16";

/** Contenido de una sección por id. */
function seccion(html, id) {
  const marca = html.indexOf(`id="${id}"`);
  assert.ok(marca >= 0, `no encontré la sección ${id}`);
  const abre = html.lastIndexOf("<section", marca);
  const cierra = html.indexOf("</section>", marca);
  assert.ok(abre >= 0 && cierra > abre, `la sección ${id} no está bien formada`);
  return html.slice(abre, cierra);
}

/**
 * Ledger sintético en memoria con el esquema REAL (migraciones del repo) y una entidad de
 * cada tipo. Sin `verificarTarjeta`, NINGÚN campo tiene marca: la compuerta debe cerrar.
 */
function abrirYSeed(verificarTarjeta = false) {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("Uno", "s1");
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("Luna", "s1");
  db.prepare(
    "INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, sesion_id) VALUES (?,?,?,?,?,?,?,?)",
  ).run("Tarjeta Azul", 1, 1842300, 5000000, "45.5", 19, 10, "s1");
  db.prepare("INSERT INTO prestamo (etiqueta, participante_id, monto_centavos, plazo, tasa, sesion_id) VALUES (?,?,?,?,?,?)")
    .run("Préstamo del auto", 2, 8940000, "34", "12.4", "s1");
  db.prepare("INSERT INTO cuenta (etiqueta, institucion, saldo_centavos, sesion_id) VALUES (?,?,?,?)")
    .run("Cuenta de nómina", "banco-x", 4318000, "s1");
  db.prepare("INSERT INTO gasto_fijo (etiqueta, monto_centavos, sesion_id) VALUES (?,?,?)")
    .run("Renta", 1450000, "s1");
  db.prepare("INSERT INTO evento (etiqueta, descripcion, deadline, sesion_id) VALUES (?,?,?,?)")
    .run("Cita con el notario", "cita", "2026-08-16", "s1");

  if (verificarTarjeta) {
    const marca = (campo, fuente) => db.prepare(
      "INSERT INTO verificacion (entidad, etiqueta, campo, fuente, verificado_en) VALUES (?,?,?,?,?)",
    ).run("tarjeta", "Tarjeta Azul", campo, fuente, "2026-08-01");
    marca("saldo", "estado-de-cuenta");
    for (const c of ["limite", "tasa", "corte", "pago"]) marca(c, "contrato");
  }
  return db;
}

// ── §8 (enmienda --db) — el constructor arma el MISMO modelo que consume el render ──
test("construirModelo mapea las cinco entidades y las verificaciones desde el ledger", () => {
  const db = abrirYSeed();
  const m = construirModelo(db, { hoy: HOY });
  assert.equal(m.personas.length, 2);
  assert.deepEqual(m.personas, ["titular", "pareja"]);
  assert.equal(m.tarjetas.length, 1);
  assert.equal(m.tarjetas[0].persona, "titular", "el primer participante es titular");
  assert.equal(m.prestamos.length, 1);
  assert.equal(m.cuentas.length, 1);
  assert.equal(m.gastos_fijos.length, 1);
  assert.equal(m.pendientes.length, 1);
  assert.equal(m.pendientes[0].titulo, "Cita con el notario");
  assert.equal(m.verificaciones.length, 0, "sin marcas no hay verificaciones");
  assert.ok(m.quincena.etiqueta.includes("agosto"), "la quincena no nombra el mes");
});

test("quincenaDe: ventana corta (1-15 o 16-fin), nunca mensual", () => {
  assert.deepEqual(quincenaDe("2026-08-15"), {
    etiqueta: "quincena del 1 al 15 de agosto", desde: "2026-08-01", hasta: "2026-08-15",
  });
  const q = quincenaDe("2026-08-31");
  assert.equal(q.desde, "2026-08-16");
  assert.equal(q.hasta, "2026-08-31");
  assert.ok(q.etiqueta.includes("16 al 31"));
});

test("personaDeParticipante: mapeo posicional a las dos personas canónicas", () => {
  const ps = [{ id: 1, nombre: "Uno" }, { id: 2, nombre: "Luna" }];
  assert.equal(personaDeParticipante(ps, 1), "titular");
  assert.equal(personaDeParticipante(ps, 2), "pareja");
  assert.equal(personaDeParticipante(ps, 99), null);
});

// ── §3 — LA COMPUERTA, vista negarse: campo sin verificar ⇒ hueco, jamás cifra ──
test("con el campo sin verificar, los paneles que descansan en él NO rinden cifra (se ven negarse)", () => {
  const db = abrirYSeed(false);
  const html = renderTablero(construirModelo(db, { hoy: HOY }), { hoy: HOY });

  // El panel de deuda depende de tarjeta.saldo/limite/tasa: sin marcas, hueco sin $.
  const deuda = seccion(html, "deuda");
  assert.ok(deuda.includes('class="hueco'), "el panel deuda no rinde el hueco");
  assert.ok(!deuda.includes("$"), "el panel deuda está cerrado y filtró una cifra");

  // La tabla de tarjetas cierra la fila (no la tabla entera).
  const tarjetas = seccion(html, "tarjetas");
  assert.ok(tarjetas.includes('<tr class="gateada">'), "la fila sin verificar no quedó cerrada");
  assert.ok(!tarjetas.match(/<td class="num">\$/), "la fila cerrada filtró un saldo");

  // Patrimonio y Vida dependen de cuenta.saldo y gasto_fijo.monto: también cerrados.
  for (const id of ["patrimonio", "vida"]) {
    const s = seccion(html, id);
    assert.ok(s.includes('class="hueco'), `el panel ${id} no rinde el hueco`);
    assert.ok(!s.includes("$"), `el panel ${id} está cerrado y filtró una cifra`);
  }

  // El rango no acordado es el hueco honesto, sin cifras.
  const gasto = seccion(html, "gasto-titular");
  assert.ok(gasto.includes("no está acordado"), "el panel de gasto no declara el rango no acordado");
  assert.ok(!gasto.includes("$"), "el panel de gasto filtró una cifra");
});

test("con el campo verificado, el MISMO panel abre y rinde cifras (la compuerta no está soldada)", () => {
  const db = abrirYSeed(true);
  const html = renderTablero(construirModelo(db, { hoy: HOY }), { hoy: HOY });

  const deuda = seccion(html, "deuda");
  assert.ok(!deuda.includes('class="hueco'), "el panel deuda está verificado y aun así rinde hueco");
  assert.ok(deuda.includes("$"), "el panel deuda abierto no rindió su total");

  const tarjetas = seccion(html, "tarjetas");
  assert.ok(!tarjetas.includes('<tr class="gateada">'), "la fila verificada sigue cerrada");
  assert.match(tarjetas, /<td class="num">\$/, "la fila abierta no rindió su saldo");
});

// ── CLI --db: el camino real completo, con el aviso de datos reales post-procesado ──
test("el CLI --db genera HTML de datos reales con los paneles no verificados cerrados", () => {
  const dir = mkdtempSync(join(tmpdir(), "tablero-db-"));
  try {
    const dbPath = join(dir, "ledger.sqlite");
    const db = openLedger(dbPath);
    migrate(db, MIGRATIONS);
    db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("Uno", "s1");
    db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("Luna", "s1");
    db.prepare(
      "INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, sesion_id) VALUES (?,?,?,?,?,?,?,?)",
    ).run("Tarjeta Azul", 1, 1842300, 5000000, "45.5", 19, 10, "s1");
    db.close();

    const salida = join(dir, "tablero.html");
    execFileSync(process.execPath, ["scripts/tablero.mjs", "--db", dbPath, "--hoy", HOY, "--salida", salida],
      { cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
    const html = readFileSync(salida, "utf8");

    assert.ok(html.includes("Datos reales"), "el HTML real no declara sus datos como reales");
    assert.ok(!html.includes("Fixture sintético"), "el aviso de fixture sobrevivió en el camino real");
    const deuda = seccion(html, "deuda");
    assert.ok(deuda.includes('class="hueco') && !deuda.includes("$"),
      "el camino --db con un campo sin verificar no dejó el panel cerrado y sin cifra");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ── CLI --db + COBERTURA: el camino real ya no calla su denominador ──────────────────
//
// `construirModelo` sigue SIN traer la cobertura, y sigue siendo correcto: sale del disco, no
// del ledger, y derivarla desde la base sería un segundo modelo compitiendo con
// `mapaDeCobertura`. Lo que cambia es que la omisión ya no produce SILENCIO: el CLI la arma en
// su frontera de I/O, y si no puede, la hoja declara ceguera. Antes no aparecía nada, y una
// hoja que rinde deuda y saldos sin decir sobre cuántos estados habla se lee como completa.
test("el CLI --db declara la cobertura leída del árbol, con hueco distinguible del cargado", () => {
  const dir = mkdtempSync(join(tmpdir(), "tablero-cob-"));
  try {
    const dbPath = join(dir, "ledger.sqlite");
    const db = openLedger(dbPath);
    migrate(db, MIGRATIONS);
    db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("Uno", "s1");
    db.close();

    // Árbol SINTÉTICO: dos "PDFs" inventados, ninguno ingerido (el ledger está vacío).
    const est = join(dir, "raiz", "data", "estados_cuenta", "banco-uno");
    mkdirSync(est, { recursive: true });
    writeFileSync(join(est, "2026-05.pdf"), "documento sintetico a\n");
    writeFileSync(join(est, "2026-07.pdf"), "documento sintetico b\n");

    const salida = join(dir, "tablero.html");
    execFileSync(process.execPath, [
      "scripts/tablero.mjs", "--db", dbPath, "--raiz", join(dir, "raiz"),
      "--hoy", HOY, "--salida", salida,
    ], { cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
    const html = readFileSync(salida, "utf8");

    assert.ok(html.includes("Datos reales"), "el camino real perdió su aviso");
    assert.match(html, /class="cob cob-parcial"/, "el camino --db volvió a callarse la cobertura");
    assert.match(html, /0 de 3 estados de cuenta/, "denominador ausente: la afirmación queda incompleta");
    assert.match(html, /class="cob-mes e-falta"/);
    assert.match(html, /class="cob-mes e-en-disco"/);
    assert.match(html, /title="junio 2026 · no hay documento/, "el mes intercalado no se dibujó como hueco");
    assert.ok(html.includes("sh ops/cargar.sh"), "la ruta para cargar no viajó a la página");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("el CLI --db sin árbol de estados declara CEGUERA, no silencio", () => {
  const dir = mkdtempSync(join(tmpdir(), "tablero-ciego-"));
  try {
    const dbPath = join(dir, "ledger.sqlite");
    const db = openLedger(dbPath);
    migrate(db, MIGRATIONS);
    db.close();
    const salida = join(dir, "tablero.html");
    const out = execFileSync(process.execPath, [
      "scripts/tablero.mjs", "--db", dbPath, "--raiz", join(dir, "vacio"),
      "--hoy", HOY, "--salida", salida,
    ], { cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
    const html = readFileSync(salida, "utf8");
    assert.match(html, /class="cob cob-ciego"/);
    assert.match(html, /No puedo decir sobre cuántos documentos hablo/);
    // Y la terminal lo dice también: el reporte leak-safe no puede ser más optimista que la página.
    assert.match(out, /cobertura: CIEGA \[sin-mapa · sin-directorio-de-estados\]/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
