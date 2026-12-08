// tanda: rapida
// Falsador del recibo 0260 — un valor declarado NO desaparece en silencio por una re-proyección.
//
// El incidente: `c2f15a0` (recibo 0102) retiró `ingreso.fijo/variable/variable.cadencia`, y la
// primera re-proyección siguiente —un `set-ingreso` de OTRA persona, el 2026-09-06— dejó
// `perfil.ingreso_*` en NULL con exit 0. Acá se reproduce esa forma EXACTA sobre un ledger y un
// store SINTÉTICOS (mkdtemp), por el CLI real, y se exige el rechazo nombrado sin un byte escrito.
// Fixtures inventadas; ningún test lee data/.
//
// Correr: node --test scripts/lib/vaciamiento-modelo.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { vaciamientosDelModelo, nombreDeVaciamiento, MOTIVO_VACIAMIENTO, LISTA_DE_TABLA } from "./vaciamiento-modelo.mjs";
import { openLedger, migrate, persistirModelo, leerModeloMaterializado, materializarConGuarda } from "./ledger.mjs";
import { proyectarEntidades, SLOTS_DEPRECADOS } from "./onboarding-proyeccion.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGRATIONS = join(ROOT, "db", "migrations");
const env = { ...process.env, NODE_NO_WARNINGS: "1" };

const MONTO = "41,234.00"; // centinela sintético: no puede salir en ningún mensaje

function correr(cli, args) {
  try {
    return { code: 0, salida: execFileSync("node", [join(ROOT, "scripts", cli), ...args], { cwd: ROOT, encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }) };
  } catch (e) { return { code: e.status, salida: `${e.stdout ?? ""}${e.stderr ?? ""}` }; }
}
const conDir = (fn) => {
  const dir = mkdtempSync(join(tmpdir(), "vac-"));
  try { fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};

// ── la función PURA ─────────────────────────────────────────────────────────────────────
test("§VAC-1 una columna de PERFIL con valor que la proyección deja vacía se NOMBRA (sin el valor)", () => {
  const actual = { perfil: [{ id: 1, sesion_id: "s", dependientes: "2", ingreso_fijo: MONTO, caja_chica: null }] };
  const v = vaciamientosDelModelo(actual, proyectarEntidades({ "perfil.dependientes": "2" }));
  assert.deepEqual(v, [{ tabla: "perfil", clave: "perfil", columna: "ingreso_fijo" }]);
  assert.equal(nombreDeVaciamiento(v[0]), "perfil.ingreso_fijo");
  assert.ok(!JSON.stringify(v).includes("41"), "leak-safe: tabla, clave y columna; jamás el valor");
});

test("§VAC-2 columnas de ENTIDAD y el TITULAR que deja de resolver; una proyección igual no vacía nada", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  const antes = { "participante[ana].laboral": "x", "tarjeta[oro].saldo": "100.00", "tarjeta[oro].limite": "900.00", "tarjeta[oro].titular": "ana" };
  persistirModelo(db, proyectarEntidades(antes), "s1");
  const actual = leerModeloMaterializado(db);
  assert.deepEqual(vaciamientosDelModelo(actual, proyectarEntidades(antes)), [], "la misma proyección ⇒ nada se vacía");

  const sinLimite = { ...antes }; delete sinLimite["tarjeta[oro].limite"];
  assert.deepEqual(vaciamientosDelModelo(actual, proyectarEntidades(sinLimite)), [{ tabla: "tarjeta", clave: "oro", columna: "limite_centavos" }]);

  const sinTitular = { ...antes, "tarjeta[oro].titular": "nadie" };
  assert.deepEqual(vaciamientosDelModelo(actual, proyectarEntidades(sinTitular)), [{ tabla: "tarjeta", clave: "oro", columna: "participante_id" }]);

  // Una FILA que desaparece entera es la pregunta de fila (guarda de conteo / quitar), declarada
  // fuera de alcance: acá no se reporta, para no bloquear una baja legítima.
  const sinTarjeta = { "participante[ana].laboral": "x" };
  assert.deepEqual(vaciamientosDelModelo(actual, proyectarEntidades(sinTarjeta)), []);
});

test("§VAC-3 persistirModelo LANZA antes de tocar un byte; `aceptarVaciado` es la salida intencional", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  persistirModelo(db, proyectarEntidades({ "perfil.dependientes": "2", "caja_chica.monto": "500.00" }), "s1");
  db.prepare("UPDATE perfil SET ingreso_fijo = ?").run(MONTO); // la forma del ledger del 2026-08-31
  assert.throws(() => persistirModelo(db, proyectarEntidades({ "perfil.dependientes": "2", "caja_chica.monto": "500.00" }), "s2"),
    (e) => e.motivo === MOTIVO_VACIAMIENTO && e.vaciamientos.length === 1 && !e.message.includes("41"));
  assert.equal(db.prepare("SELECT ingreso_fijo f, sesion_id s FROM perfil").get().s, "s1", "rechazado ⇒ el modelo no se reconstruyó");

  const g = materializarConGuarda(db, proyectarEntidades({ "perfil.dependientes": "2", "caja_chica.monto": "500.00" }), "s3");
  assert.equal(g.ok, false);
  assert.equal(g.motivo, MOTIVO_VACIAMIENTO);
  const f = materializarConGuarda(db, proyectarEntidades({ "perfil.dependientes": "2", "caja_chica.monto": "500.00" }), "s4", { force: true });
  assert.equal(f.ok, true);
  assert.deepEqual(f.vaciamientos.map(nombreDeVaciamiento), ["perfil.ingreso_fijo"], "--force lo hace Y lo nombra");
  assert.equal(db.prepare("SELECT ingreso_fijo f FROM perfil").get().f, null);
});

test("§VAC-4 la guarda cubre TODAS las tablas que `persistirModelo` reconstruye", () => {
  const fuente = readFileSync(join(ROOT, "scripts", "lib", "ledger.mjs"), "utf8");
  const tablas = JSON.parse(fuente.match(/const TABLAS_MODELO = (\[[^\]]*\])/)[1]);
  for (const t of tablas) if (t !== "perfil") assert.ok(LISTA_DE_TABLA[t], `tabla ${t} sin lista de proyección en vaciamiento-modelo`);
  assert.equal(Object.keys(LISTA_DE_TABLA).length + 1, tablas.length, "ni de más ni de menos");
});

// ── ★ el INCIDENTE, por el CLI real ─────────────────────────────────────────────────────
// ANTES (main 25b239b, medido sobre copias el 2026-10-06): este mismo `set-ingreso` salía 0 y
// dejaba `perfil.ingreso_fijo` en NULL. DESPUÉS: exit 1, el campo NOMBRADO, ni store ni modelo
// tocados.
test("§VAC-5 ★ retirar un slot que el modelo tiene materializado YA NO vacía el perfil en el siguiente set-*", () => {
  conDir((dir) => {
    const store = join(dir, "ses.jsonl");
    const db = join(dir, "l.sqlite");
    // Agosto: la entrevista v1 (slots del hogar, hoy retirados) + participantes.
    const agosto = { sesion_id: "2026-08-05T00:00:00.000Z#sint", hash: "sint", generado_en: "2026-08-05T00:00:00.000Z",
      participante: null, revocada: false,
      respuestas: { "participante[ana].laboral": "x", "participante[beto].laboral": "y", "perfil.dependientes": "0",
        "ingreso.fijo": MONTO, "ingreso.variable": "1,000.00", "ingreso.variable.cadencia": "anual" } };
    writeFileSync(store, `${JSON.stringify(agosto)}\n`);
    // El ledger del 2026-08-31: el perfil con el ingreso materializado (lo que el MAPEO previo
    // a c2f15a0 hacía). Se escribe a mano porque el MAPEO de hoy ya no lo produce.
    const l = openLedger(db);
    migrate(l, MIGRATIONS);
    persistirModelo(l, proyectarEntidades({ "participante[ana].laboral": "x", "participante[beto].laboral": "y", "perfil.dependientes": "0" }), agosto.sesion_id);
    l.prepare("UPDATE perfil SET ingreso_fijo = ?, ingreso_variable = ?, ingreso_variable_cadencia = ?").run(MONTO, "1,000.00", "anual");
    l.close();
    const lineasAntes = readFileSync(store, "utf8");

    // El 2026-09-06: se declara el ingreso de la OTRA persona.
    const r = correr("onboarding-mantenimiento.mjs", ["set-ingreso", "--etiqueta", "beto", "--modalidad", "observado",
      "--neto", "20000.00", "--db", db, "--store", store]);
    assert.equal(r.code, 1, r.salida);
    assert.match(r.salida, new RegExp(`\\[${MOTIVO_VACIAMIENTO}\\]`));
    assert.match(r.salida, /perfil\.ingreso_fijo/);
    assert.match(r.salida, /perfil\.ingreso_variable_cadencia/);
    assert.ok(!r.salida.includes("41,234") && !r.salida.includes("41234"), "el rechazo no imprime el valor");
    assert.equal(readFileSync(store, "utf8"), lineasAntes, "nada se anexó al store");
    const despues = openLedger(db);
    assert.equal(despues.prepare("SELECT ingreso_fijo f FROM perfil").get().f, MONTO, "el valor sigue en el modelo");
    assert.equal(despues.prepare("SELECT COUNT(*) c FROM ingreso").get().c, 0, "y el ingreso nuevo no entró a medias");
    despues.close();

    // onboarding-modelo también lo niega y lo nombra; con --force lo hace Y lo dice.
    const m = correr("onboarding-modelo.mjs", ["--db", db, "--store", store]);
    assert.equal(m.code, 1, m.salida);
    assert.match(m.salida, /perfil\.ingreso_fijo/);
    const mf = correr("onboarding-modelo.mjs", ["--db", db, "--store", store, "--force"]);
    assert.equal(mf.code, 0, mf.salida);
    assert.match(mf.salida, /VACIADO por --force \(3\)/);
  });
});

test("§VAC-6 sobre un modelo AL DÍA la guarda no estorba: un set-* normal sigue entrando", () => {
  conDir((dir) => {
    const store = join(dir, "ses.jsonl");
    const db = join(dir, "l.sqlite");
    const a = correr("onboarding-mantenimiento.mjs", ["set-ingreso", "--etiqueta", "ana", "--modalidad", "observado", "--neto", "1000.00", "--db", db, "--store", store]);
    assert.equal(a.code, 0, a.salida);
    const b = correr("onboarding-mantenimiento.mjs", ["set-ingreso", "--etiqueta", "ana", "--dia-pago", "15", "--db", db, "--store", store]);
    assert.equal(b.code, 0, b.salida);
    assert.equal(readFileSync(store, "utf8").split("\n").filter(Boolean).length, 2);
  });
});

test("§VAC-7 la proyección de HOY sigue tratando los slots del hogar como retirados (no se reabren)", () => {
  for (const s of ["ingreso.fijo", "ingreso.variable", "ingreso.variable.cadencia"]) assert.ok(SLOTS_DEPRECADOS.has(s));
  const p = proyectarEntidades({ "ingreso.fijo": MONTO });
  assert.equal(p.perfil.ingreso_fijo, undefined, "la cura NO re-materializa el slot retirado (SPEC-PL§E1 sigue en pie)");
});

// ── la otra puerta: una MIGRACIÓN que reconstruya una tabla del modelo ──────────────────
// LA EXCEPCIÓN, una y PROBADA: la 0039 reconstruye `meta` porque SQLite no quita un NOT NULL con
// ALTER, y la descripción opcional es parte del GO del 2026-10-08 (D3 de §horizontes-H2). Una
// reconstrucción no se exime por estar en esta lista: se exime porque §VAC-8b MIDE que la copia es
// TOTAL (cada fila, cada columna, con su id). Agregar otra acá sin su prueba es abrir la puerta.
const RECONSTRUCCIONES_PROBADAS = new Map([["0039_meta_cadena.sql", "meta"]]);

test("§VAC-8 ninguna migración BORRA, RENOMBRA ni RECONSTRUYE una tabla del modelo (salvo la probada en §VAC-8b)", () => {
  const modelo = [...Object.keys(LISTA_DE_TABLA), "perfil"];
  for (const f of readdirSync(MIGRATIONS).filter((x) => x.endsWith(".sql"))) {
    const sql = readFileSync(join(MIGRATIONS, f), "utf8").replace(/--.*$/gm, "").toLowerCase();
    for (const t of modelo) {
      if (RECONSTRUCCIONES_PROBADAS.get(f) === t) continue;
      assert.ok(!new RegExp(`drop\\s+table\\s+(if\\s+exists\\s+)?${t}\\b`).test(sql), `${f} borra ${t}`);
      assert.ok(!new RegExp(`alter\\s+table\\s+${t}\\s+(rename|drop)`).test(sql), `${f} renombra o borra una columna de ${t}`);
      assert.ok(!new RegExp(`alter\\s+table\\s+\\w+\\s+rename\\s+to\\s+${t}\\b`).test(sql), `${f} reconstruye ${t}`);
    }
  }
});

test("§VAC-8b la reconstrucción de `meta` (0039) COPIA TODO: cada fila y cada columna, con su id; las nuevas nacen vacías", () => {
  conDir((dir) => {
    // El libro de ANTES: todas las migraciones menos la 0039 y las que vengan después.
    const viejas = join(dir, "migraciones-viejas");
    mkdirSync(viejas);
    for (const f of readdirSync(MIGRATIONS).filter((x) => x.endsWith(".sql") && x < "0039")) {
      writeFileSync(join(viejas, f), readFileSync(join(MIGRATIONS, f)));
    }
    const db = openLedger(join(dir, "l.sqlite"));
    migrate(db, viejas);
    const filas = [
      [7, "descripción sintética", 123456, "2031-12", "s1", "meta-sintetica-a"],
      [9, "otra", null, null, "s2", "meta-sintetica-b"],
      [11, "fila legada sin etiqueta", 1, "2032-01-15", "s3", null],
    ];
    const ins = db.prepare("INSERT INTO meta (id, descripcion, target_centavos, deadline, sesion_id, etiqueta) VALUES (?,?,?,?,?,?)");
    for (const f of filas) ins.run(...f);
    const antes = db.prepare("SELECT id, descripcion, target_centavos, deadline, sesion_id, etiqueta FROM meta ORDER BY id").all();
    assert.equal(migrate(db, MIGRATIONS) >= 1, true, "la 0039 corrió");
    const despues = db.prepare("SELECT * FROM meta ORDER BY id").all();
    assert.deepEqual(despues.map(({ orden, depende_de, estado, cuenta, ...viejo }) => viejo), antes.map((x) => ({ ...x })));
    for (const m of despues) assert.deepEqual([m.orden, m.depende_de, m.estado, m.cuenta], [null, null, null, null]);
    // y el índice de la clave natural sobrevive al rename
    assert.throws(() => db.exec("INSERT INTO meta (sesion_id, etiqueta) VALUES ('s', 'meta-sintetica-a')"), /UNIQUE/);
    // control no vacuo: la regla que la 0039 vino a cambiar SÍ cambió (descripción opcional)
    db.exec("INSERT INTO meta (sesion_id, etiqueta) VALUES ('s', 'meta-sintetica-c')");
  });
});
