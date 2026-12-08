// lectura-no-escribe — el FALSADOR del hallazgo de la categorización (2026-10-06): un comando
// de LECTURA jamás cambia el ledger.
//
// El hallazgo: tras `categorizar --dry-run` y `categorizacion-grupos medir --memoria` sobre una
// COPIA, el sha256 del libro cambió y su tamaño creció. La causa: `categorizar` llamaba
// `migrate()` en el camino de `--dry-run`, y `openLedger` abre en lectura-escritura. La cura
// (recibo de este PR): `abrirLedgerLectura` abre con `readOnly: true`, no crea el fichero y no
// migra; los caminos de lectura la usan y jamás `openLedger`.
//
// LO QUE MIDE ESTE TEST, para CADA comando de lectura del inventario:
//   1. sha256 del libro ANTES == DESPUÉS de correrlo (fixture SINTÉTICA, en un temporal);
//   2. sobre un libro DETRÁS de las migraciones, `categorizar --dry-run` NO lo migra (éste es el
//      defecto exacto que abría el hallazgo: un dry-run aplicaba los ALTER pendientes);
//   3. un comando de lectura NO crea el fichero cuando no existe.
//
// Deshacer la cura (volver a `openLedger`+`migrate` en un camino de lectura) hace fallar (1) o
// (2) o (3). Se corre en el CI (`node --test`), como el resto de la suite.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  openLedger, migrate, insertEstado, insertTransacciones, upsertAsercion, insertCategorizacion,
} from "./ledger.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGRATIONS = join(ROOT, "db", "migrations");
const DEB = "_cuentas/banco-sintetico/cheques";

const sha256 = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");

/**
 * Siembra un ledger con el esquema REAL completo (todas las migraciones) y datos SINTÉTICOS:
 * modelo del hogar + transacciones + aserciones + categorización. Suficiente para que cada
 * comando de lectura del inventario recorra su camino real de lectura (no salga "vacío" antes).
 */
function sembrarCompleto(db) {
  migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("Uno", "s1");
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("Dos", "s1");
  db.prepare("INSERT INTO perfil (sesion_id, dependientes, ingreso_fijo) VALUES (?,?,?)").run("s1", 0, 1);
  const tarjeta = db.prepare(
    "INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, cat, cat_supuesto, pago_minimo_centavos, sesion_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
  );
  tarjeta.run("Azul sint", 1, 1842300, 5000000, "45.5", 19, 10, "bbva", null, null, 46125, "s1");
  tarjeta.run("Roja sint", 2, 455000, 2000000, "52.0", 25, 15, "santander/Roja", null, null, null, "s1");
  db.prepare("INSERT INTO prestamo (etiqueta, participante_id, monto_centavos, plazo, tasa, prioritaria, sesion_id) VALUES (?,?,?,?,?,?,?)")
    .run("Familiar sint", 1, 3000000, "24", "0", 1, "s1");
  db.prepare("INSERT INTO prestamo (etiqueta, participante_id, monto_centavos, plazo, tasa, prioritaria, sesion_id) VALUES (?,?,?,?,?,?,?)")
    .run("Auto sint", 2, 8940000, "34", "12.4", 0, "s1");
  db.prepare("INSERT INTO cuenta (etiqueta, institucion, saldo_centavos, sesion_id) VALUES (?,?,?,?)")
    .run("Corriente sint", DEB, 1234500, "s1");
  db.prepare("INSERT INTO gasto_fijo (etiqueta, monto_centavos, clase_flujo, sesion_id) VALUES (?,?,?,?)")
    .run("Renta sint", 1450000, "gasto-real", "s1");
  db.prepare("INSERT INTO evento (etiqueta, descripcion, deadline, sesion_id) VALUES (?,?,?,?)")
    .run("Notario sint", "cita", "2026-10-09", "s1");
  db.prepare("INSERT INTO ingreso (etiqueta, modalidad, neto_centavos, periodicidad_pago, dia_pago, inicio, sesion_id) VALUES (?,?,?,?,?,?,?)")
    .run("Sueldo sint", "nomina", 4000000, "mensual", 28, "2026-01-01", "s1");

  const estado = (institucion, periodo, anterior, cierre) => {
    const sha = `sha-sint-${institucion.replace(/\W/g, "")}-${periodo}`;
    const e = insertEstado(db, { institucion, periodo, archivo: `${periodo}.pdf`, origen_sha256: sha, formato: "pdf", ingerido_en: "2026-10-01T00:00:00Z" });
    insertTransacciones(db, e, [
      { fecha: `${periodo}-05`, descripcion: "CARGO SINTETICO UNO", monto_centavos: -111100, moneda: "MXN" },
      { fecha: `${periodo}-06`, descripcion: "CARGO SINTETICO DOS", monto_centavos: -7700, moneda: "MXN" },
    ], sha);
    // Aserciones SELF-CONSISTENTES (convención `deuda`: cierre = anterior − Σ monto, Σ = −118800),
    // para que `verificar saldos` recorra su camino y salga verde (exit 0), no con un 4 por datos
    // sintéticos mal cuadrados.
    upsertAsercion(db, {
      institucion, periodo, convencion: "deuda", saldo_anterior_centavos: anterior, saldo_cierre_centavos: cierre,
      origen_sha256: sha, fuente: "estado-de-cuenta", creada_en: "2026-10-01T00:00:00Z", saldo_a_meses_centavos: null,
    });
    return e;
  };
  const e1 = estado("bbva", "2026-08", 100000, 218800);
  estado("bbva", "2026-09", 218800, 337600);
  // Categoriza las filas para que `reconciliar --dry-run`/`--por-mes` y `costo-tarjetas` tengan
  // su camino real de lectura (capa derivada presente).
  const filas = db.prepare("SELECT id FROM transaccion WHERE estado_id = ?").all(e1);
  for (const f of filas) insertCategorizacion(db, f.id, { categoria: "gasto.efectivo", meta: null, regla: "taxonomia" });

  const marca = db.prepare("INSERT INTO verificacion (entidad, etiqueta, campo, fuente, verificado_en) VALUES (?,?,?,?,?)");
  for (const campo of ["saldo", "tasa"]) marca.run("tarjeta", "Azul sint", campo, "estado-de-cuenta", "2026-09-28");
  return db;
}

/** Un ledger DETRÁS de las migraciones (sólo hasta la 0016): el que exponía el hallazgo. */
function sembrarParcial(db) {
  db.exec("CREATE TABLE IF NOT EXISTS _migraciones (nombre TEXT PRIMARY KEY, aplicada_en TEXT NOT NULL);");
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files) {
    if (f > "0016_tarjeta_institucion.sql") break;
    db.exec(readFileSync(join(MIGRATIONS, f), "utf8"));
    db.prepare("INSERT INTO _migraciones (nombre, aplicada_en) VALUES (?, ?)").run(f, new Date().toISOString());
  }
  return db;
}

const node = (args, opts = {}) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", ...opts });
const salida = (r) => `${r.stdout}${r.stderr}`;

// EL INVENTARIO de comandos de lectura (uno por renglón). `parcial: true` = se corre también
// contra el libro DETRÁS de las migraciones, que es donde el hallazgo medía el daño.
const INVENTARIO = [
  { nombre: "categorizar --dry-run", args: (db) => ["scripts/categorizar.mjs", "--db", db, "--dry-run"], parcial: true },
  { nombre: "categorizar --sin-categoria", args: (db) => ["scripts/categorizar.mjs", "--db", db, "--sin-categoria"] },
  { nombre: "categorizacion-grupos medir", args: (db) => ["scripts/categorizacion-grupos.mjs", "medir", "--db", db] },
  { nombre: "categorizacion-grupos medir --memoria", args: (db) => ["scripts/categorizacion-grupos.mjs", "medir", "--memoria", "--db", db], parcial: true },
  { nombre: "verificar listar", args: (db) => ["scripts/verificar.mjs", "listar", "--db", db] },
  { nombre: "verificar saldos", args: (db) => ["scripts/verificar.mjs", "saldos", "--db", db] },
  { nombre: "calendario-pagos", args: (db) => ["scripts/calendario-pagos.mjs", "--db", db] },
  { nombre: "estrategia-deuda", args: (db) => ["scripts/estrategia-deuda.mjs", "--db", db] },
  { nombre: "costo-tarjetas", args: (db) => ["scripts/costo-tarjetas.mjs", "--db", db] },
  { nombre: "compromisos", args: (db) => ["scripts/compromisos.mjs", "--db", db] },
  { nombre: "reconciliar --dry-run", args: (db) => ["scripts/reconciliar.mjs", "--dry-run", "--db", db] },
  { nombre: "reconciliar --por-mes", args: (db) => ["scripts/reconciliar.mjs", "--por-mes", "--db", db] },
  { nombre: "asesor censo", args: (db) => ["scripts/asesor.mjs", "censo", "--db", db], parcial: true },
  { nombre: "documentos plan", args: (db, dir) => ["scripts/documentos.mjs", "plan", "--db", db, "--raiz", join(dir, "documentos")], parcial: true },
  { nombre: "documentos vencidos", args: (db) => ["scripts/documentos.mjs", "vencidos", "--db", db], parcial: true },
  { nombre: "exportar-beancount", args: (db, dir) => ["scripts/exportar-beancount.mjs", "--db", db, "--salida", join(dir, "libro.beancount")] },
];

test("§LECTURA-1 · cada comando de lectura deja el sha256 del ledger INTACTO", () => {
  const dir = mkdtempSync(join(tmpdir(), "lectura-"));
  try {
    const base = join(dir, "base.sqlite");
    const db = sembrarCompleto(openLedger(base));
    db.close();

    for (const cmd of INVENTARIO) {
      const run = join(dir, `run-${cmd.nombre.replace(/\W+/g, "-")}.sqlite`);
      copyFileSync(base, run);
      const antes = sha256(run);
      const r = node(cmd.args(run, dir));
      assert.ok(!r.error, `${cmd.nombre} no arrancó: ${r.error?.message}`);
      // Los exit codes de los lectores son DOCUMENTADOS y varían (p. ej. `calendario-pagos` sale
      // 4 = alerta de vencimiento, `verificar saldos` 4 = rota). Lo que mide este test es que el
      // LIBRO no cambie, y que ningún camino de lectura intente ESCRIBIR sobre él.
      assert.ok([0, 1, 2, 3, 4, 5].includes(r.status), `${cmd.nombre} murió raro (${r.status}): ${salida(r).slice(0, 400)}`);
      const despues = sha256(run);
      assert.equal(despues, antes, `${cmd.nombre} cambió el sha256 del ledger`);
      assert.ok(!/readonly database/i.test(salida(r)), `${cmd.nombre} intentó escribir sobre un libro en sólo lectura:\n${salida(r).slice(0, 400)}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("§LECTURA-2 · sobre un libro DETRÁS de las migraciones, un dry-run NO lo migra", () => {
  const dir = mkdtempSync(join(tmpdir(), "lectura-"));
  try {
    const base = join(dir, "parcial.sqlite");
    const db = sembrarParcial(openLedger(base));
    db.close();

    // El defecto exacto: `categorizar --dry-run` aplicaba los ALTER pendientes al abrir.
    for (const cmd of INVENTARIO.filter((c) => c.parcial)) {
      const run = join(dir, `run-${cmd.nombre.replace(/\W+/g, "-")}.sqlite`);
      copyFileSync(base, run);
      const antes = sha256(run);
      const r = node(cmd.args(run, dir));
      // No se exige exit 0 acá: algunos caminos de lectura se degradan con gracia o salen con su
      // código documentado. Lo que se mide es que el LIBRO no cambie.
      assert.ok([0, 1, 2, 3].includes(r.status), `${cmd.nombre} murió raro (${r.status}): ${salida(r).slice(0, 400)}`);
      const despues = sha256(run);
      assert.equal(despues, antes, `${cmd.nombre} cambió el sha256 de un libro detrás de las migraciones`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("§LECTURA-3 · un comando de lectura NO crea el ledger si no existe", () => {
  const dir = mkdtempSync(join(tmpdir(), "lectura-"));
  try {
    const ausente = join(dir, "no-existe.sqlite");
    const r = node(["scripts/categorizar.mjs", "--db", ausente, "--dry-run"]);
    assert.notEqual(r.status, 0, "un dry-run sobre un libro ausente no debería salir limpio");
    assert.equal(existsSync(ausente), false, "un comando de lectura CREÓ el ledger");
    assert.match(salida(r), /ledger-ausente/, "el rechazo debe NOMBRAR que no hay ledger");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
