// Tests del CLI `formas` (`scripts/formas-transferencia.mjs`) y de su atajo `ops/categorias.sh formas`
// (recibo 0326). Ledger SINTÉTICO en un sqlite de descarte: el mismo de las pruebas de la lib, con
// sus centinelas de nombre, número, terminación e importes.
//
// Correr: node --test scripts/lib/formas-transferencia-cli.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { openLedger, migrate, insertEstado, insertTransacciones, insertTerminaciones } from "./ledger.mjs";
import {
  FILAS, DEB, TAR, TERMINACION, CENTINELA_NOMBRE, CENTINELA_NUMERO, IMPORTES_CENTINELA,
} from "../../tests/herramientas/formas-transferencia-sintetica.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGRATIONS = join(ROOT, "db", "migrations");

function ledger(dir) {
  const ruta = join(dir, "l.sqlite");
  const db = openLedger(ruta);
  migrate(db, MIGRATIONS);
  const estados = new Map();
  for (const [inst, , , ] of FILAS) {
    if (estados.has(inst)) continue;
    const sha = createHash("sha256").update(inst).digest("hex");
    const id = insertEstado(db, { institucion: inst, periodo: "2026-04", archivo: "x.pdf", origen_sha256: sha, formato: "pdf", ingerido_en: "2026-05-01T00:00:00Z" });
    estados.set(inst, { id, sha });
    db.prepare(`INSERT INTO asercion_saldo (institucion, periodo, convencion, saldo_cierre_centavos, origen_sha256, fuente, creada_en) VALUES (?, '2026-04', ?, 0, ?, 'documento', '2026-05-01T00:00:00Z')`)
      .run(inst, inst === DEB ? "activo" : "deuda", sha);
  }
  for (const [inst, { id, sha }] of estados) {
    insertTransacciones(db, id, FILAS.filter((f) => f[0] === inst).map(([, fecha, descripcion, monto_centavos]) => ({ fecha, descripcion, monto_centavos, moneda: "MXN" })), sha);
  }
  insertTerminaciones(db, estados.get(TAR).id, [{ terminacion: TERMINACION, rol: "titular" }]);
  db.close();
  return ruta;
}

const node = (args, opts = {}) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", ...opts });
const salida = (r) => `${r.stdout}${r.stderr}`;
const sha = (ruta) => createHash("sha256").update(readFileSync(ruta)).digest("hex");

function enDescarte(fn) {
  const dir = mkdtempSync(join(tmpdir(), "formas-"));
  try { return fn(dir, ledger(dir)); } finally { rmSync(dir, { recursive: true, force: true }); }
}
const base = (dir, db) => ["scripts/formas-transferencia.mjs", "--db", db, "--local", join(dir, "no-local.json"), "--reclasificaciones", join(dir, "no-store.json")];

test("§FCLI-1 · cargos: cuenta las tres subpoblaciones, con formas, señales y caminos; el ledger queda intacto", () => {
  enDescarte((dir, db) => {
    const antes = sha(db);
    const r = node(base(dir, db));
    assert.equal(r.status, 0, salida(r));
    assert.match(r.stdout, /^formas — cargos POR DECLARAR \(sólo conteos\)/);
    assert.match(r.stdout, /\n {2}5 por declarar \(lado-contradicho:\n {5}ingreso\.transferencia\)\n {2}\+1 gemelas OCR/);
    assert.match(r.stdout, /\+1 «pago transf» sin spei, sin regla/);
    assert.match(r.stdout, /━━ por declarar · 5\n {2}las reclamó: spei 4 · abono 1/);
    assert.match(r.stdout, / {5}2 {2}pago transf · spei transferencia a ·\n {5}2 {2}pago transferencia spei hora #\n {5}1 {2}otras \(una sola fila cada una\)/);
    assert.match(r.stdout, / {2}termina como tarjeta tuya +1\n/);
    assert.match(r.stdout, /deuda 1 · cuenta 0 · otra 0 · ambiguo 0/);
    assert.match(r.stdout, /grupo por importe {2}→ grupos +2\n/);
    assert.match(r.stdout, /━━ todas · 7\n {2}por carpeta:\n {5}7 {2}_cuentas\/banco-sintetico\/cheques/);
    assert.match(r.stdout, / {5}4 {2}2026-03\n {5}3 {2}2026-04/);
    assert.equal(sha(db), antes, "una lectura cambió un byte del ledger");
    // La terminal del capitán mide ~56 columnas.
    const anchas = r.stdout.split("\n").filter((l) => [...l].length > 56);
    assert.deepEqual(anchas, [], "una línea no cabe en 56 columnas");
  });
});

test("§FCLI-2 · --lado abono mide lo que entra; --json es UNA línea con el mismo censo", () => {
  enDescarte((dir, db) => {
    const r = node([...base(dir, db), "--lado", "abono"]);
    assert.equal(r.status, 0, salida(r));
    assert.match(r.stdout, /^formas — abonos por transferencia/);
    assert.match(r.stdout, /ya tienen categoría +1\n/);
    const j = node([...base(dir, db), "--json"]);
    assert.equal(j.status, 0, salida(j));
    assert.equal(j.stdout.trim().split("\n").length, 1);
    const o = JSON.parse(j.stdout);
    assert.equal(o.version, 1);
    assert.equal(o.ok, true);
    assert.equal(o.lado, "cargo");
    assert.deepEqual([o.reclamadas.n, o.gemelas.n, o.sinSpei.n, o.todas.n], [5, 1, 1, 7]);
  });
});

test("§FCLI-3 · el «por declarar» es el MISMO de `probar`", () => {
  enDescarte((dir, db) => {
    const p = node(["scripts/categorizar.mjs", "--db", db, "--local", join(dir, "no-local.json"), "--dry-run", "--json"]);
    assert.equal(p.status, 0, salida(p));
    const probar = JSON.parse(p.stdout);
    const f = JSON.parse(node([...base(dir, db), "--json"]).stdout);
    assert.equal(f.reclamadas.n, probar.por_declarar["ingreso.transferencia"]);
  });
});

test("§FCLI-4 · banderas: lista blanca (exit 2 nombrada), lado inválido, ledger ausente — y con --json el rechazo es dato", () => {
  enDescarte((dir, db) => {
    const r = node([...base(dir, db), "--bd", "x"]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /bandera no reconocida: --bd/);
    const l = node([...base(dir, db), "--lado", "ambos", "--json"]);
    assert.equal(l.status, 2);
    assert.deepEqual(JSON.parse(l.stdout), { version: 1, ok: false, motivo: "lado-invalido" });
    const a = node(["scripts/formas-transferencia.mjs", "--db", join(dir, "no-existe.sqlite")]);
    assert.equal(a.status, 2);
    assert.match(a.stderr, /no encuentro el ledger/);
    writeFileSync(join(dir, "malo.json"), "{");
    const m = node([...base(dir, db), "--local", join(dir, "malo.json")]);
    assert.equal(m.status, 1);
    assert.match(m.stderr, /\[local-ilegible\]/);
  });
});

test("§FCLI-5 · FUGA: ni el nombre, ni el número, ni la terminación, ni un importe salen por stdout, stderr o --json", () => {
  enDescarte((dir, db) => {
    const corridas = [
      node(base(dir, db)), node([...base(dir, db), "--lado", "abono"]),
      node([...base(dir, db), "--json"]), node([...base(dir, db), "--json", "--lado", "abono"]),
    ];
    for (const r of corridas) {
      assert.equal(r.status, 0, salida(r));
      const s = salida(r);
      for (const w of CENTINELA_NOMBRE.split(" ")) assert.ok(!s.toUpperCase().includes(w), `salió «${w}»`);
      assert.ok(!s.includes(CENTINELA_NUMERO), "salió el número");
      assert.ok(!s.includes(TERMINACION), "salió la terminación");
      for (const imp of IMPORTES_CENTINELA) assert.ok(!s.includes(imp), `salió un importe (${imp})`);
      assert.ok(!/SPEI|TRANSFERENCIA|AMAZON|RECEPCION/.test(s), "salió una descripción cruda");
    }
  });
});

test("§FCLI-6 · EN VIVO: `sh ops/categorias.sh formas [abonos]` arma la invocación; otra palabra es uso", () => {
  enDescarte((dir, db) => {
    const env = { ...process.env, FC_DB: db, FC_LOCAL: join(dir, "no-local.json"), FC_STORE: join(dir, "no-store.json"), FC_SESION: join(dir, "no-sesion.json") };
    const correr = (...a) => spawnSync("bash", [join(ROOT, "ops", "categorias.sh"), ...a], { cwd: ROOT, env, encoding: "utf8" });
    const c = correr("formas");
    assert.equal(c.status, 0, salida(c));
    assert.match(c.stdout, /^formas — cargos POR DECLARAR/);
    const a = correr("formas", "abonos");
    assert.equal(a.status, 0, salida(a));
    assert.match(a.stdout, /^formas — abonos por transferencia/);
    const u = correr("formas", "montos");
    assert.equal(u.status, 2);
    assert.match(u.stdout, /uso: sh ops\/categorias\.sh formas \[abonos\]/);
    assert.equal(statSync(db).size > 0, true);
  });
});
