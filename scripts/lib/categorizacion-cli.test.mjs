// Tests de los CLIs de la categorización v4 (recibo 0236): `categorizacion-local.mjs`,
// `categorizar.mjs` con `--local`, y `ops/categorias.sh`. Ledger SINTÉTICO en un sqlite de
// descarte; el CI corre sólo `node --test`, así que el guion de ops se mide acá también.
//
// Correr: node --test scripts/lib/categorizacion-cli.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { openLedger, migrate, insertEstado, insertTransacciones } from "./ledger.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGRATIONS = join(ROOT, "db", "migrations");
const DEB = "_cuentas/banco-sintetico/cheques";
const CENTINELA = "PERSONA CENTINELA QZX";

function ledger(dir) {
  const ruta = join(dir, "l.sqlite");
  const db = openLedger(ruta);
  migrate(db, MIGRATIONS);
  const e = insertEstado(db, { institucion: DEB, periodo: "2026-03", archivo: "d.pdf", origen_sha256: "d".repeat(64), formato: "pdf", ingerido_en: "2026-04-01T00:00:00Z" });
  insertTransacciones(db, e, [
    { fecha: "2026-03-05", descripcion: "RETIRO SIN TARJETA EN ATM SINTETICO", monto_centavos: -111100, moneda: "MXN" },
    { fecha: "2026-03-06", descripcion: "RETIRO SIN TARJETA EN ATM SINTETICO", monto_centavos: -7700, moneda: "MXN" },
    { fecha: "2026-03-07", descripcion: `PAGO TRANSF ${CENTINELA}`, monto_centavos: -22200, moneda: "MXN" },
  ], "d".repeat(64));
  db.prepare(`INSERT INTO asercion_saldo (institucion, periodo, convencion, saldo_cierre_centavos, origen_sha256, fuente, creada_en) VALUES (?, '2026-03', 'activo', 0, ?, 'documento', '2026-04-01T00:00:00Z')`).run(DEB, "d".repeat(64));
  db.close();
  return ruta;
}

const node = (args, opts = {}) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", ...opts });
const salida = (r) => `${r.stdout}${r.stderr}`;

test("§CLI-1 · agregar SIMULA y no escribe nada sin --confirmar; con él escribe un archivo 0600", () => {
  const dir = mkdtempSync(join(tmpdir(), "catcli-"));
  try {
    const db = ledger(dir);
    const local = join(dir, "local.json");
    const base = ["scripts/categorizacion-local.mjs", "agregar", "--db", db, "--local", local, "--texto", "sin tarjeta",
      "--categoria", "gasto.vivienda", "--lado", "cargo", "--debito", "--importe", "1,111.00", "--importe", "999.99", "--hoy", "2026-10-05"];
    const r = node(base);
    assert.equal(r.status, 0, salida(r));
    assert.match(r.stdout, /capturaría 1 movimiento\(s\); hoy están en: gasto\.efectivo=1/);
    assert.match(r.stdout, /por mes: 2026-03=1/);
    assert.equal(existsSync(local), false, "una simulación escribió el archivo");
    const r2 = node([...base, "--confirmar"]);
    assert.equal(r2.status, 0, salida(r2));
    assert.equal(statSync(local).mode & 0o777, 0o600, "el archivo lleva importes del capitán: 0600");
    const guardado = JSON.parse(readFileSync(local, "utf8"));
    assert.deepEqual(guardado.reglas[0].importes_centavos, [111100, 99999], "las banderas REPETIBLES acumulan (no se queda sólo con la última)");
    assert.deepEqual(guardado.reglas[0].instituciones, [DEB], "--debito = las cuentas con convención activo del ledger");
    for (const out of [salida(r), salida(r2)]) assert.ok(!/111100|1,111|999\.99|99999/.test(out), "un importe salió a la terminal");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§CLI-2 · el contrato de lado y la lista blanca se cumplen en el CLI (exit 1 y 2)", () => {
  const dir = mkdtempSync(join(tmpdir(), "catcli-"));
  try {
    const db = ledger(dir);
    const local = join(dir, "local.json");
    const r = node(["scripts/categorizacion-local.mjs", "agregar", "--db", db, "--local", local, "--texto", "pago transf", "--categoria", "ingreso.extraordinario", "--lado", "cargo", "--debito"]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /lado-contradice-categoria/);
    const r2 = node(["scripts/categorizacion-local.mjs", "agregar", "--bd", db]);
    assert.equal(r2.status, 2);
    assert.match(r2.stderr, /bandera no reconocida: --bd/);
    const r3 = node(["scripts/categorizacion-local.mjs", "agregar", "--db", db, "--local", local, "--texto", "sin tarjeta", "--categoria", "gasto.vivienda", "--lado", "cargo", "--debito", "--importe", "-5"]);
    assert.equal(r3.status, 1, "un importe negativo o ilegible se rechaza");
    assert.equal(existsSync(local), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§CLI-3 · ver NO imprime el texto de una regla (puede ser un nombre) salvo --textos", () => {
  const dir = mkdtempSync(join(tmpdir(), "catcli-"));
  try {
    const db = ledger(dir);
    const local = join(dir, "local.json");
    writeFileSync(local, JSON.stringify({ version: 1, reglas: [{ texto: CENTINELA.toLowerCase(), categoria: "gasto.vivienda", lado: "cargo", instituciones: [DEB] }] }));
    const r = node(["scripts/categorizacion-local.mjs", "ver", "--db", db, "--local", local]);
    assert.equal(r.status, 0, salida(r));
    assert.match(r.stdout, /#1 {2}→ gasto\.vivienda .* captura 1/);
    assert.ok(!salida(r).toLowerCase().includes("centinela"), "ver filtró el texto de la regla");
    const r2 = node(["scripts/categorizacion-local.mjs", "ver", "--db", db, "--local", local, "--textos"]);
    assert.ok(r2.stdout.toLowerCase().includes("centinela"), "--textos es para TU terminal: ahí sí sale");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§CLI-4 · categorizar aplica el archivo local, lo DICE, y rechaza uno inválido sin categorizar a medias", () => {
  const dir = mkdtempSync(join(tmpdir(), "catcli-"));
  try {
    const db = ledger(dir);
    const local = join(dir, "local.json");
    const sinArchivo = node(["scripts/categorizar.mjs", "--db", db, "--local", local, "--dry-run"]);
    assert.equal(sinArchivo.status, 0, salida(sinArchivo));
    assert.match(sinArchivo.stdout, /reglas locales: no hay/);
    assert.match(sinArchivo.stdout, /por DINERO: cargos [\d.]+% · abonos —%/, "sin abonos la cobertura no es 0% ni 100%");
    assert.match(sinArchivo.stdout, /sin-categoria=1/, "la transferencia a una contraparte sin regla queda sin categoría");
    writeFileSync(local, JSON.stringify({ version: 1, reglas: [{ texto: "sin tarjeta", categoria: "gasto.vivienda", lado: "cargo", instituciones: [DEB], importes_centavos: [111100] }] }));
    const con = node(["scripts/categorizar.mjs", "--db", db, "--local", local, "--dry-run"]);
    assert.equal(con.status, 0, salida(con));
    assert.match(con.stdout, /gasto\.vivienda=1/);
    assert.match(con.stdout, /gasto\.efectivo=1/, "el retiro de otro importe sigue siendo efectivo");
    assert.match(con.stdout, /reglas locales: 1 regla\(s\) tuya\(s\), 1 movimiento\(s\)/);
    writeFileSync(local, JSON.stringify({ version: 1, reglas: [{ texto: "sin tarjeta", categoria: "ingreso.nomina", lado: "cargo", instituciones: [DEB] }] }));
    const malo = node(["scripts/categorizar.mjs", "--db", db, "--local", local, "--dry-run"]);
    assert.equal(malo.status, 1);
    assert.match(malo.stderr, /\[local-invalido\].*#1:lado-contradice-categoria/);
    for (const r of [sinArchivo, con, malo]) assert.ok(!salida(r).toLowerCase().includes("centinela"), "categorizar imprimió una descripción");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// --- ops/categorias.sh --------------------------------------------------------------------
const GUION = readFileSync(join(ROOT, "ops", "categorias.sh"), "utf8");
const CODIGO = GUION.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");

test("§OPS-1 · cada línea del Uso cabe en 40 columnas y el guion parsea", () => {
  const uso = GUION.split("\n").filter((l) => /^#\s+sh ops\/categorias\.sh/.test(l)).map((l) => l.replace(/^#\s+/, ""));
  assert.ok(uso.length >= 9, "el bloque de Uso perdió renglones");
  for (const l of uso) assert.ok(l.length <= 40, `«${l}» mide ${l.length}: al pegarla se parte en dos comandos`);
  const n = spawnSync("bash", ["-n", join(ROOT, "ops", "categorias.sh")], { encoding: "utf8" });
  assert.equal(n.status, 0, n.stderr);
});

test("§OPS-2 · el guion NO decide nada: arma invocaciones; ninguna regla ni categoría de ingreso escrita a mano", () => {
  assert.ok(!/ingreso\.(nomina|extraordinario)[^\n]*--lado cargo/.test(CODIGO), "un cargo hacia ingreso escrito en el guion");
  assert.ok(!/importes_centavos|\d{4,}/.test(CODIGO), "un importe escrito en el guion");
  assert.match(CODIGO, /--confirmar/, "la escritura existe");
  // La escritura sólo corre después de un `s` explícito.
  assert.match(CODIGO, /if \[ "\$__cg_ok" = "s" \]; then\s+node "\$CLI" agregar [^\n]*--confirmar/);
});

test("§OPS-3 · EN VIVO: contestar N no escribe nada; contestar s escribe la regla simulada", () => {
  const dir = mkdtempSync(join(tmpdir(), "catcli-"));
  try {
    const db = ledger(dir);
    const local = join(dir, "local.json");
    const env = { ...process.env, FC_DB: db, FC_LOCAL: local, FC_STORE: join(dir, "no-store.json"), FC_SESION: join(dir, "no-sesion.json") };
    const correr = (entrada) => spawnSync("bash", [join(ROOT, "ops", "categorias.sh"), "renta"], { cwd: ROOT, env, input: entrada, encoding: "utf8" });
    const no = correr("1111\n\nn\n");
    assert.equal(no.status, 0, salida(no));
    assert.match(no.stdout, /capturaría 1 movimiento/);
    assert.equal(existsSync(local), false, "contestar N escribió el archivo");
    const si = correr("1111\n\ns\n");
    assert.equal(si.status, 0, salida(si));
    const g = JSON.parse(readFileSync(local, "utf8"));
    assert.deepEqual(g.reglas.map((r) => [r.texto, r.categoria, r.lado]), [["sin tarjeta", "gasto.vivienda", "cargo"]]);
    const sinImporte = correr("\n");
    assert.equal(sinImporte.status, 2, "una renta sin importes no es regla: retiraría también el efectivo");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§CLI-5 · reclasificar filtra por VARIAS categorías, por lado y por convención (encontrar el finiquito)", () => {
  const dir = mkdtempSync(join(tmpdir(), "catcli-"));
  try {
    const ruta = ledger(dir);
    const db = openLedger(ruta);
    const TAR = "banco-sintetico/tarjeta";
    const e = insertEstado(db, { institucion: TAR, periodo: "2026-03", archivo: "t.pdf", origen_sha256: "e".repeat(64), formato: "pdf", ingerido_en: "2026-04-01T00:00:00Z" });
    insertTransacciones(db, e, [
      { fecha: "2026-03-09", descripcion: "SU PAGO GRACIAS SINTETICO", monto_centavos: 50000, moneda: "MXN" },
      { fecha: "2026-03-10", descripcion: "ABONO SINTETICO", monto_centavos: 70000, moneda: "MXN" },
      { fecha: "2026-03-11", descripcion: "COMERCIO SINTETICO", monto_centavos: -100, moneda: "MXN" },
    ], "e".repeat(64));
    db.prepare(`INSERT INTO asercion_saldo (institucion, periodo, convencion, saldo_cierre_centavos, origen_sha256, fuente, creada_en) VALUES (?, '2026-03', 'deuda', 0, ?, 'documento', '2026-04-01T00:00:00Z')`).run(TAR, "e".repeat(64));
    db.close();
    const store = join(dir, "recl.json");
    const r = node(["scripts/reclasificar.mjs", "--db", ruta, "--store", store, "--local", join(dir, "no-existe.json"),
      "--categoria", "mecanica.pago-deuda,ingreso.transferencia", "--lado", "abono", "--convencion", "deuda"], { input: "q\n" });
    assert.equal(r.status, 0, salida(r));
    assert.match(r.stdout, /reclasificar: 2 de 2 fila\(s\) de 'mecanica\.pago-deuda,ingreso\.transferencia'/, "las dos de la tarjeta, ninguna de la cuenta");
    const r2 = node(["scripts/reclasificar.mjs", "--db", ruta, "--store", store, "--convencion", "luna"], { input: "q\n" });
    assert.equal(r2.status, 2);
    assert.equal(existsSync(store), false, "salir con q no escribe nada");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// --- VIVIENDA POR TOTAL MENSUAL (recibo 0237) ----------------------------------------------
// Dos meses sintéticos: 2026-01 cuadra (dos tandas + una transferencia a un peso del total) y
// 2026-02 es AMBIGUO (dos transferencias caben). Total sintético: 9 000 pesos.
function ledgerVivienda(dir) {
  const ruta = join(dir, "v.sqlite");
  const db = openLedger(ruta);
  migrate(db, MIGRATIONS);
  const meses = {
    "2026-01": [["RETIRO SIN TARJETA EN ATM SINTETICO", -400000, "02"], ["RETIRO SIN TARJETA EN ATM SINTETICO", -400000, "03"], [`PAGO TRANSF 08:15 ${CENTINELA}`, -99900, "10"], [`PAGO TRANSF 13:40 ${CENTINELA}`, -333300, "20"]],
    "2026-02": [["RETIRO SIN TARJETA EN ATM SINTETICO", -400000, "02"], ["RETIRO SIN TARJETA EN ATM SINTETICO", -400000, "03"], [`PAGO TRANSF 09:10 ${CENTINELA}`, -100000, "10"], [`PAGO TRANSF 10:20 ${CENTINELA}`, -101100, "12"]],
  };
  for (const [periodo, fs] of Object.entries(meses)) {
    const sha = periodo.at(-1).repeat(64);
    const e = insertEstado(db, { institucion: DEB, periodo, archivo: `${periodo}.pdf`, origen_sha256: sha, formato: "pdf", ingerido_en: "2026-04-01T00:00:00Z" });
    insertTransacciones(db, e, fs.map(([descripcion, monto_centavos, dia], i) => ({ fecha: `${periodo}-${dia}`, descripcion: `${descripcion} ${i}`, monto_centavos, moneda: "MXN" })), sha);
    db.prepare(`INSERT INTO asercion_saldo (institucion, periodo, convencion, saldo_cierre_centavos, origen_sha256, fuente, creada_en) VALUES (?, ?, 'activo', 0, ?, 'documento', '2026-04-01T00:00:00Z')`).run(DEB, periodo, sha);
  }
  db.close();
  return ruta;
}
// El total y la tolerancia jamás se imprimen: ni en pesos, ni con coma, ni en centavos.
const TOTAL_FUGA = /9,000|9000|900000/;

test("§CLI-V1 · vivienda: el total entra por STDIN, se SIMULA por mes, y sólo con --confirmar se escribe (0600)", () => {
  const dir = mkdtempSync(join(tmpdir(), "catcli-"));
  try {
    const db = ledgerVivienda(dir);
    const local = join(dir, "local.json");
    const base = ["scripts/categorizacion-local.mjs", "vivienda", "--db", db, "--local", local, "--debito", "--hoy", "2026-10-05"];
    const r = node(base, { input: "9,000\n\n" });
    assert.equal(r.status, 0, salida(r));
    assert.match(r.stdout, /nueva → vivienda por TOTAL MENSUAL · tolerancia ±\$50\.00 · 2\.\.3 retiros \+ 1 transferencia · 1 carpeta\(s\)/);
    assert.match(r.stdout, /2026-01 {2}✓ resuelto {2}2 retiro\(s\) \+ 1 transferencia → vivienda/);
    assert.match(r.stdout, /2026-02 {2}\? AMBIGUO {2}2 combinaciones caben: los retiros son los mismos en todas; difieren en la transferencia \(2 candidatas\)/);
    assert.match(r.stdout, /resumen: 1 resuelto\(s\) · 1 ambiguo\(s\) · 0 sin combinación → 3 movimiento\(s\) a vivienda, 0 retiro\(s\) a efectivo/);
    assert.match(r.stdout, /respecto de hoy cambiarían: gasto\.efectivo→gasto\.vivienda=2 sin-categoria→gasto\.vivienda=1/);
    assert.match(r.stdout, /otra tolerancia \(resueltos\/ambiguos\/sin combinación\): ±\$0\.00 → 1\/0\/1 · ±\$25\.00 → 1\/1\/0 · ±\$50\.00 → 1\/1\/0/);
    assert.match(r.stdout, /Un mes AMBIGUO se resuelve marcando a mano cuál transferencia es la de vivienda \(sh ops\/categorias\.sh marcar\)/);
    assert.equal(existsSync(local), false, "una simulación escribió el archivo");
    const r2 = node([...base, "--confirmar"], { input: "9,000\n\n" });
    assert.equal(r2.status, 0, salida(r2));
    assert.equal(statSync(local).mode & 0o777, 0o600, "el archivo lleva el total del capitán: 0600");
    const g = JSON.parse(readFileSync(local, "utf8"));
    assert.deepEqual(g.vivienda_mensual, { total_centavos: 900000, tolerancia_centavos: 5000, instituciones: [DEB], texto_retiro: "sin tarjeta", texto_transferencia: "pago transf", min_retiros: 2, max_retiros: 3, declarada_en: "2026-10-05" });
    assert.deepEqual(g.reglas, []);
    for (const out of [salida(r), salida(r2)]) {
      assert.ok(!TOTAL_FUGA.test(out), "el total salió a la terminal");
      assert.ok(!out.toLowerCase().includes("centinela"), "una descripción salió a la terminal");
    }
    // Declararla otra vez la REEMPLAZA (hay una sola), y lo dice.
    const r3 = node(base, { input: "9000\n0\n" });
    assert.match(r3.stdout, /REEMPLAZA la declarada → vivienda por TOTAL MENSUAL · tolerancia ±\$0\.00/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§CLI-V2 · el total NO puede ir en argv (no existe la bandera); sin total, o con algo ilegible, se rechaza sin escribir", () => {
  const dir = mkdtempSync(join(tmpdir(), "catcli-"));
  try {
    const db = ledgerVivienda(dir);
    const local = join(dir, "local.json");
    const base = ["scripts/categorizacion-local.mjs", "vivienda", "--db", db, "--local", local, "--debito"];
    const argv = node([...base, "--total", "9000"], { input: "" });
    assert.equal(argv.status, 2);
    assert.match(argv.stderr, /bandera no reconocida: --total/);
    const vacio = node(base, { input: "" });
    assert.equal(vacio.status, 1);
    assert.match(vacio.stderr, /\[total-invalido\]/);
    const tol = node(base, { input: "9000\n-5\n" });
    assert.equal(tol.status, 1);
    assert.match(tol.stderr, /\[tolerancia-invalida\]/);
    const rango = node([...base, "--max-retiros", "9", "--confirmar"], { input: "9000\n\n" });
    assert.equal(rango.status, 1);
    assert.match(rango.stderr, /retiros-fuera-de-rango/);
    assert.equal(existsSync(local), false);
    for (const r of [argv, vacio, tol, rango]) assert.ok(!TOTAL_FUGA.test(salida(r)), "un rechazo repitió el total");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§CLI-V3 · ver muestra la regla y su tabla por mes; quitar --vivienda la saca sólo con --confirmar; categorizar la aplica y lo dice", () => {
  const dir = mkdtempSync(join(tmpdir(), "catcli-"));
  try {
    const db = ledgerVivienda(dir);
    const local = join(dir, "local.json");
    node(["scripts/categorizacion-local.mjs", "vivienda", "--db", db, "--local", local, "--debito", "--confirmar"], { input: "9000\n\n" });
    const ver = node(["scripts/categorizacion-local.mjs", "ver", "--db", db, "--local", local]);
    assert.equal(ver.status, 0, salida(ver));
    assert.match(ver.stdout, /vivienda por TOTAL MENSUAL · tolerancia ±\$50\.00/);
    assert.match(ver.stdout, /2026-01 {2}✓ resuelto/);
    assert.match(ver.stdout, /2026-02 {2}\? AMBIGUO/);
    assert.ok(!/sin tarjeta|pago transf/.test(ver.stdout), "ver imprimió los textos sin --textos");
    const cat = node(["scripts/categorizar.mjs", "--db", db, "--local", local, "--dry-run"]);
    assert.equal(cat.status, 0, salida(cat));
    assert.match(cat.stdout, /vivienda por total mensual: 1 mes\(es\) resuelto\(s\) · 1 ambiguo\(s\) · 0 sin combinación → 3 a vivienda, 0 retiro\(s\) a efectivo/);
    assert.match(cat.stdout, /ambiguos \(más de una combinación cabe; no se clasifica\): 2026-02/);
    assert.match(cat.stdout, /gasto\.vivienda=3/);
    for (const r of [ver, cat]) assert.ok(!TOTAL_FUGA.test(salida(r)) && !salida(r).toLowerCase().includes("centinela"));
    const sim = node(["scripts/categorizacion-local.mjs", "quitar", "--db", db, "--local", local, "--vivienda"]);
    assert.equal(sim.status, 0, salida(sim));
    assert.ok("vivienda_mensual" in JSON.parse(readFileSync(local, "utf8")), "quitar sin --confirmar la sacó");
    const q = node(["scripts/categorizacion-local.mjs", "quitar", "--db", db, "--local", local, "--vivienda", "--confirmar"]);
    assert.equal(q.status, 0, salida(q));
    assert.equal("vivienda_mensual" in JSON.parse(readFileSync(local, "utf8")), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§CLI-V4 · reclasificar --mes muestra SÓLO ese mes (para marcar la transferencia de un mes ambiguo) y rechaza otra forma", () => {
  const dir = mkdtempSync(join(tmpdir(), "catcli-"));
  try {
    const db = ledgerVivienda(dir);
    const store = join(dir, "recl.json");
    const r = node(["scripts/reclasificar.mjs", "--db", db, "--store", store, "--local", join(dir, "no.json"), "--mes", "2026-02",
      "--categoria", "sin-categoria,gasto.vivienda", "--lado", "cargo", "--convencion", "activo"], { input: "q\n" });
    assert.equal(r.status, 0, salida(r));
    assert.match(r.stdout, /reclasificar: 2 de 2 fila\(s\) de 'sin-categoria,gasto\.vivienda'/, "las dos transferencias de febrero, ninguna de enero");
    const mal = node(["scripts/reclasificar.mjs", "--db", db, "--store", store, "--mes", "2026-2"], { input: "q\n" });
    assert.equal(mal.status, 2);
    assert.equal(existsSync(store), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§OPS-V1 · EN VIVO: `marcar` muestra sólo candidatas, elige por número y re-simula el mes", () => {
  const dir = mkdtempSync(join(tmpdir(), "catcli-"));
  try {
    const db = ledgerVivienda(dir);
    const local = join(dir, "local.json");
    const store = join(dir, "reclasificaciones.json");
    const conPropia = openLedger(db);
    const estadoFebrero = conPropia.prepare("SELECT id, origen_sha256 FROM estado_cuenta WHERE periodo = '2026-02'").get();
    insertTransacciones(conPropia, estadoFebrero.id, [{ fecha: "2026-02-14", descripcion: `PAGO TRANSF 11:30 ${CENTINELA}`, monto_centavos: -99500, moneda: "MXN" }], estadoFebrero.origen_sha256);
    conPropia.close();
    const env = { ...process.env, FC_DB: db, FC_LOCAL: local, FC_STORE: store, FC_SESION: join(dir, "no-sesion.json") };
    const correr = (sub, entrada) => spawnSync("bash", [join(ROOT, "ops", "categorias.sh"), sub], { cwd: ROOT, env, input: entrada, encoding: "utf8" });
    const no = correr("vivienda", "9000\n\nn\n");
    assert.equal(no.status, 0, salida(no));
    assert.match(no.stdout, /resumen: 1 resuelto\(s\) · 1 ambiguo\(s\)/);
    assert.equal(existsSync(local), false, "contestar N escribió el archivo");
    const si = correr("vivienda", "9000\n100\ns\n");
    assert.equal(si.status, 0, salida(si));
    assert.equal(JSON.parse(readFileSync(local, "utf8")).vivienda_mensual.tolerancia_centavos, 10000, "la tolerancia tecleada viaja");
    assert.equal(correr("vivienda", "\n").status, 2, "sin total no hay regla");
    const ledgerAbierto = openLedger(db);
    const propia = ledgerAbierto.prepare("SELECT linea_hash FROM transaccion WHERE descripcion LIKE '%11:30%'").get();
    ledgerAbierto.close();
    writeFileSync(store, `${JSON.stringify({ version: 1, overrides: [{ linea_hash: propia.linea_hash, categoria: "mecanica.traspaso-propio", fecha: "2026-10-05" }] }, null, 2)}\n`);
    const m = correr("marcar", "2026-02\n2\n");
    assert.equal(m.status, 0, salida(m));
    assert.match(m.stdout, /2 transferencia\(s\) candidata\(s\)/);
    assert.match(m.stdout, /2026-02-10 · 09:10 · \$1,000\.00/);
    assert.match(m.stdout, /2026-02-12 · 10:20 · \$1,011\.00/);
    assert.doesNotMatch(m.stdout, /11:30|\$995\.00/, "el traspaso propio apareció como candidato");
    assert.match(m.stdout, /2026-02 re-simulado después de marcar:/);
    assert.match(m.stdout, /2026-02  ✓ resuelto/);
    const guardado = JSON.parse(readFileSync(store, "utf8"));
    assert.deepEqual(guardado.overrides.map((o) => o.categoria).sort(), ["gasto.vivienda", "mecanica.traspaso-propio"]);
    const vq = correr("quitar", "v\ns\n");
    assert.equal(vq.status, 0, salida(vq));
    assert.equal("vivienda_mensual" in JSON.parse(readFileSync(local, "utf8")), false, "quitar `v` no sacó la regla mensual");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§OPS-V2 · el total NUNCA va en argv: sólo `printf` (un builtin) lo toca, y la bandera `--total` no existe", () => {
  const usos = CODIGO.split("\n").filter((l) => l.includes("$total"));
  assert.ok(usos.length >= 2, "el guion ya no pregunta el total");
  for (const l of usos) {
    assert.match(l, /^\s*(printf '%s\\n%s\\n' "\$total" "\$tol" \||if \[ -z "\$total" \])/, `«${l.trim()}» usa el total fuera de printf`);
    // Lo que va DESPUÉS de la tubería es el proceso nuevo: ahí la cifra sería argv.
    assert.ok(!/\$total|\$tol\b/.test(l.split("|").slice(1).join("|")), `«${l.trim()}» pasa el total como argumento del proceso`);
  }
  assert.ok(!/--total\b/.test(CODIGO), "el guion pasa el total como bandera");
  const cli = readFileSync(join(ROOT, "scripts", "categorizacion-local.mjs"), "utf8");
  const banderas = cli.match(/const BANDERAS = new Set\(\[([^\]]*)\]\)/)[1];
  assert.ok(!/"total"|"tolerancia"/.test(banderas), "el CLI acepta el total por argv");
});

test("§CLI-V5 · los CINCO CLI que componen le pasan la regla mensual (si uno se olvida, su lista mentiría)", () => {
  // Desde SPEC-app-local§2 (PR 1) tres de ellos componen por la capa de acciones: la composición
  // vive UNA vez en `lib/acciones/comun.mjs`, y ésa es la que tiene que llevar la regla mensual.
  const fuente = (ruta) => readFileSync(join(ROOT, ruta), "utf8");
  const sitios = ["scripts/categorizar.mjs", "scripts/proponer-reglas.mjs", "scripts/lib/acciones/comun.mjs"];
  for (const ruta of sitios) {
    const llamadas = fuente(ruta).match(/categorizarLedger\(\{[\s\S]*?\}\)/g) || [];
    assert.ok(llamadas.length >= 1, `${ruta} no compone`);
    for (const l of llamadas) assert.match(l, /viviendaMensual/, `${ruta} compone sin la regla del total mensual`);
  }
  for (const cli of ["reclasificar.mjs", "categorizacion-local.mjs", "categorizacion-grupos.mjs"]) {
    const src = fuente(join("scripts", cli));
    assert.ok(!/categorizarLedger\(/.test(src), `${cli} compone por su cuenta en vez de pedírselo a las acciones`);
    assert.match(src, /from "\.\/lib\/acciones\//, `${cli} no compone por la capa de acciones`);
  }
});

// --- BODA: marcar en lote (gasto.boda, sólo por override) -----------------------------------
// Tres meses sintéticos: dos cargos en enero, uno en febrero, uno en abril (fuera de la ventana)
// y un ABONO en febrero que dice «boda» (un regalo): un abono jamás se marca como gasto.
function ledgerBoda(dir) {
  const ruta = join(dir, "b.sqlite");
  const db = openLedger(ruta);
  migrate(db, MIGRATIONS);
  const meses = {
    "2026-01": [[`SPEI ENVIADO ${CENTINELA}`, -500000, "05"], ["COMPRA COMERCIO SINTETICO", -120000, "08"]],
    "2026-02": [[`SPEI ENVIADO ${CENTINELA}`, -300000, "03"], ["SPEI RECIBIDO REGALO BODA SINTETICO", 250000, "04"]],
    "2026-04": [[`SPEI ENVIADO ${CENTINELA}`, -700000, "02"]],
  };
  for (const [periodo, fs] of Object.entries(meses)) {
    const sha = periodo.at(-1).repeat(64);
    const e = insertEstado(db, { institucion: DEB, periodo, archivo: `${periodo}.pdf`, origen_sha256: sha, formato: "pdf", ingerido_en: "2026-05-01T00:00:00Z" });
    insertTransacciones(db, e, fs.map(([descripcion, monto_centavos, dia]) => ({ fecha: `${periodo}-${dia}`, descripcion, monto_centavos, moneda: "MXN" })), sha);
    db.prepare(`INSERT INTO asercion_saldo (institucion, periodo, convencion, saldo_cierre_centavos, origen_sha256, fuente, creada_en) VALUES (?, ?, 'activo', 0, ?, 'documento', '2026-05-01T00:00:00Z')`).run(DEB, periodo, sha);
  }
  db.close();
  return ruta;
}
const BODA_FUGA = /5,000|500000|3,000|300000|7,000|700000|2,500|250000/;
const marcadasA = (store, cat) => JSON.parse(readFileSync(store, "utf8")).overrides.filter((o) => o.categoria === cat);

test("§CLI-BODA-1 · --marcar: cola de sí/no hacia UNA categoría, ventana de meses, sin abonos; el store guarda hashes y categorías", () => {
  const dir = mkdtempSync(join(tmpdir(), "catcli-"));
  try {
    const db = ledgerBoda(dir);
    const store = join(dir, "recl.json");
    const base = ["scripts/reclasificar.mjs", "--db", db, "--store", store, "--local", join(dir, "no.json"), "--hoy", "2026-10-05",
      "--marcar", "gasto.boda", "--categoria", "sin-categoria,gasto.*,mecanica.traspaso-propio,ingreso.*", "--desde", "2026-01", "--hasta", "2026-03"];
    // Por peso: el SPEI de enero, el de febrero, la compra. Contesto sí, sí, no.
    const r = node(base, { input: "s\ns\n\n" });
    assert.equal(r.status, 0, salida(r));
    assert.match(r.stdout, /reclasificar --marcar gasto\.boda: 3 de 3 fila\(s\)/, "el abono «boda» o el mes de abril entraron a la cola");
    assert.match(r.stdout, /2 de 3 contestada\(s\) marcada\(s\)/);
    assert.equal(marcadasA(store, "gasto.boda").length, 2);
    const guardado = readFileSync(store, "utf8");
    assert.ok(!guardado.includes("CENTINELA") && !guardado.includes("SPEI") && !BODA_FUGA.test(guardado), "el store guardó texto o importes");
    assert.ok(!BODA_FUGA.test(salida(r)), "un importe salió a la terminal");
    // Lo ya marcado no vuelve a la cola: queda la compra sola, y `q` no escribe nada nuevo.
    const r2 = node(base, { input: "q\n" });
    assert.match(r2.stdout, /1 de 1 fila\(s\)/);
    assert.equal(marcadasA(store, "gasto.boda").length, 2);
    // Después de componer, las dos son gasto.boda (el override gana a todo).
    const c = node(["scripts/categorizar.mjs", "--db", db, "--reclasificaciones", store, "--local", join(dir, "no.json"), "--dry-run"]);
    assert.equal(c.status, 0, salida(c));
    assert.match(salida(c), /gasto\.boda/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§CLI-BODA-2 · --marcar se NIEGA nombrado: destino inexistente o `sin-categoria`, ventana al revés, --texto sin --marcar, filtro que no nombra nada", () => {
  const dir = mkdtempSync(join(tmpdir(), "catcli-"));
  try {
    const db = ledgerBoda(dir);
    const store = join(dir, "recl.json");
    const r = (extra) => node(["scripts/reclasificar.mjs", "--db", db, "--store", store, "--local", join(dir, "no.json"), ...extra], { input: "q\n" });
    for (const extra of [["--marcar", "gasto.luna"], ["--marcar", "sin-categoria"], ["--marcar", "gasto.boda", "--desde", "2026-03", "--hasta", "2026-01"],
      ["--texto", "spei"], ["--desde", "2026-01"], ["--marcar", "gasto.boda", "--categoria", "gasto.no-existe"], ["--marcar", "gasto.boda", "--desde", "2026-1"]]) {
      const x = r(extra);
      assert.equal(x.status, 2, `${extra.join(" ")} ⇒ ${salida(x)}`);
    }
    assert.equal(existsSync(store), false, "un rechazo escribió el store");
    // --texto acota la cola y NO se guarda en ningún lado.
    const t = node(["scripts/reclasificar.mjs", "--db", db, "--store", store, "--local", join(dir, "no.json"), "--marcar", "gasto.boda",
      "--categoria", "sin-categoria,gasto.*", "--texto", "comercio sintetico"], { input: "s\n" });
    assert.equal(t.status, 0, salida(t));
    assert.match(t.stdout, /1 de 1 fila\(s\)/);
    assert.ok(!readFileSync(store, "utf8").toLowerCase().includes("comercio"), "el texto del filtro se guardó");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§OPS-BODA · EN VIVO: `boda` pregunta la ventana y el texto, y marca por la cola de --marcar", () => {
  const dir = mkdtempSync(join(tmpdir(), "catcli-"));
  try {
    const db = ledgerBoda(dir);
    const store = join(dir, "recl.json");
    const env = { ...process.env, FC_DB: db, FC_LOCAL: join(dir, "no.json"), FC_STORE: store, FC_SESION: join(dir, "no-sesion.json") };
    const correr = (entrada) => spawnSync("bash", [join(ROOT, "ops", "categorias.sh"), "boda"], { cwd: ROOT, env, input: entrada, encoding: "utf8" });
    const r = correr("2026-01\n2026-02\n\ns\n\n\n");
    assert.equal(r.status, 0, salida(r));
    assert.match(r.stdout, /reclasificar --marcar gasto\.boda: 3 de 3/);
    assert.equal(marcadasA(store, "gasto.boda").length, 1);
    const t = correr("\n\ncentinela\nq\n");
    assert.equal(t.status, 0, salida(t));
    assert.match(t.stdout, /reclasificar --marcar gasto\.boda: 2 de 2/, "el texto acota: los dos SPEI que quedan (enero ya marcado no)");
    // Ningún comando del guion pone la categoría de la boda en una REGLA local.
    assert.ok(!/categorizacion-local\.mjs[^\n]*gasto\.boda|CLI[^\n]*gasto\.boda/.test(CODIGO), "el guion arma una regla hacia gasto.boda");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§CLI-BODA-3 · la entrada que se ACABA es salir, nunca «sí»: con una sola respuesta se marca una sola fila", () => {
  const dir = mkdtempSync(join(tmpdir(), "catcli-"));
  try {
    const db = ledgerBoda(dir);
    const store = join(dir, "recl.json");
    const r = node(["scripts/reclasificar.mjs", "--db", db, "--store", store, "--local", join(dir, "no.json"), "--marcar", "gasto.boda",
      "--categoria", "sin-categoria,gasto.*"], { input: "s\n" });
    assert.equal(r.status, 0, salida(r));
    assert.match(r.stdout, /1 de 1 contestada\(s\) marcada\(s\)/);
    assert.equal(marcadasA(store, "gasto.boda").length, 1, "el fin de la entrada marcó filas que nadie contestó");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
